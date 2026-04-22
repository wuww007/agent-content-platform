import { SourceType } from '@prisma/client';
import { getPrismaContext } from '../../core/prisma-context.js';
import { createGLMCacheRelevanceLLM } from '../../core/llm-tools.js';
import { extractTagsFromQuery } from './tag-extractor.js';
import { extractTextFromContent } from '../utils.js';
import { CHECK_RELEVANCE_PROMPT } from '../prompts/material-cache.js';
import { logger } from '../../core/logger.js';

interface CacheResultEntry {
  title: string;
  url: string;
  snippet: string;
  sourceType?: SourceType;
  domainScore?: number;
  isOfficial?: boolean;
  tags?: string[];
}

export interface ScoredCacheEntry {
  material: {
    id: string;
    query: string;
    tags: string[];
    title: string;
    url: string;
    snippet: string;
    sourceType: SourceType;
    domainScore: number;
    isOfficial: boolean;
    lastRelevanceCheckAt: Date | null;
    lastRelevanceResult: boolean | null;
  };
  tagOverlap: number;
}

const CACHE_TTL_MS = 2 * 24 * 60 * 60 * 1000; // 2 days — fast-moving topics (Next.js, Docker) shift faster

/**
 * Look up SharedMaterial entries that share tags with the given query.
 * Returns entries sorted by tag overlap (desc), limited to topK.
 */
export async function lookupCacheByTags(
  query: string,
  topK = 3
): Promise<ScoredCacheEntry[]> {
  const tags = await extractTagsFromQuery(query);
  if (tags.length === 0) return [];

  const materials = await getPrismaContext().sharedMaterial.findMany({
    where: {
      tags: { hasSome: tags },
    },
    orderBy: [{ useCount: 'desc' }, { lastUsedAt: 'desc' }],
    take: 20,
    select: {
      id: true, query: true, tags: true, title: true, url: true,
      snippet: true, sourceType: true, domainScore: true, isOfficial: true,
      lastRelevanceCheckAt: true, lastRelevanceResult: true,
    },
  });

  if (!materials || materials.length === 0) return [];

  const scored = materials
    .map((m) => ({
      material: m,
      tagOverlap: m.tags.filter((t) => tags.includes(t)).length,
    }))
    .filter((e) => e.tagOverlap > 0)
    .sort((a, b) => b.tagOverlap - a.tagOverlap)
    .slice(0, topK);

  logger.debug(
    { query, tags, found: materials.length, scored: scored.length },
    'Cache lookup by tags'
  );
  return scored;
}

export interface RelevanceCheckResult {
  relevant: boolean;
  reason: string;
}

/**
 * Use LLM to check whether cached results are still relevant for a new query.
 * Caches the result for 7 days to avoid repeated LLM calls.
 */
export async function checkCacheRelevance(
  material: ScoredCacheEntry['material'],
  newQuery: string
): Promise<RelevanceCheckResult> {
  const now = new Date();

  // Reuse cached result within TTL
  if (
    material.lastRelevanceCheckAt &&
    now.getTime() - material.lastRelevanceCheckAt.getTime() < CACHE_TTL_MS &&
    material.lastRelevanceResult !== null
  ) {
    return { relevant: material.lastRelevanceResult, reason: 'cached (within TTL)' };
  }

  const resultsSummary = material.snippet.slice(0, 300);
  const prompt = CHECK_RELEVANCE_PROMPT
    .replace('{cachedQuery}', material.query)
    .replace('{results}', resultsSummary)
    .replace('{newQuery}', newQuery);

  try {
    const response = await createGLMCacheRelevanceLLM().invoke(prompt);
    const content = extractTextFromContent(response.content);
    const jsonMatch = content.match(/\{[\s\S]*?\}/);

    let result: RelevanceCheckResult = { relevant: true, reason: 'parse failed, default to relevant' };

    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { relevant: boolean; reason: string };
      result = { relevant: parsed.relevant, reason: parsed.reason };

      // Update TTL cache in DB
      await getPrismaContext().sharedMaterial.update({
        where: { id: material.id },
        data: {
          lastRelevanceCheckAt: now,
          lastRelevanceResult: parsed.relevant,
        },
      });
    }

    return result;
  } catch (err) {
    logger.warn({ err }, 'Relevance check failed, default to relevant');
    return { relevant: true, reason: 'LLM error, default to relevant' };
  }
}

export interface CacheHit {
  material: ScoredCacheEntry['material'];
  tagOverlap: number;
  relevance: RelevanceCheckResult;
}

/**
 * Full cache lookup + relevance check pipeline.
 * Returns null if no usable cache hit found.
 */
export async function getCacheHit(query: string): Promise<CacheHit | null> {
  const candidates = await lookupCacheByTags(query);

  for (const { material, tagOverlap } of candidates) {
    const relevance = await checkCacheRelevance(material, query);
    if (relevance.relevant) {
      logger.info(
        { query, materialId: material.id, tagOverlap, reason: relevance.reason },
        'Cache hit found'
      );
      return { material, tagOverlap, relevance };
    }
  }
  return null;
}

/**
 * Save web search results to the shared cache, tagged with content-extracted tags.
 * Each result carries its own tags inferred from its title + snippet.
 * Called after every search API call so the cache grows over time.
 */
export async function saveToSharedCache(
  query: string,
  results: CacheResultEntry[]
): Promise<void> {
  if (results.length === 0) return;

  const now = new Date();
  const urls = results.map((r) => r.url);

  // Batch-read existing records (1 DB roundtrip instead of n)
  const existing = await getPrismaContext().sharedMaterial.findMany({
    where: { url: { in: urls } },
    select: { url: true, tags: true },
  });
  const existingMap = new Map((existing || []).map((e) => [e.url, e.tags]));

  await getPrismaContext().$transaction(
    results.map((result) => {
      const existingTags = existingMap.get(result.url);
      const resultTags = result.tags ?? [];
      const mergedTags = existingTags
        ? [...new Set([...existingTags, ...resultTags])]
        : resultTags;

      return getPrismaContext().sharedMaterial.upsert({
        where: { url: result.url },
        create: {
          query,
          tags: mergedTags,
          title: result.title,
          url: result.url,
          snippet: result.snippet,
          sourceType: result.sourceType ?? SourceType.UNKNOWN,
          domainScore: result.domainScore ?? 0,
          isOfficial: result.isOfficial ?? false,
          lastUsedAt: now,
          useCount: 0,
        },
        update: {
          tags: mergedTags,
          lastUsedAt: now,
          useCount: { increment: 1 },
        },
      });
    })
  );
}
