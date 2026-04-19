# Shared Materials Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 researchNode 调用 Bing Search 之前，通过 LLM 提取搜索 Query 的标签，在共享素材库（shared_materials 表）中查找命中标签的缓存结果，再用 LLM 判断缓存是否仍 relevant，以减少重复的 Bing API 调用。

**Architecture:**
1. 新建 `SharedMaterial` 表存储跨 generation 共享的搜索结果及标签
2. LLM tag extraction：每次搜索前从 Query 提取 3-5 个标签
3. 缓存命中：按标签交集匹配，取交集最大的记录
4. LLM relevance check：用 1-2 句话的快速判断决定是否复用缓存
5. 命中则跳过 Bing 调用；未命中或 relevance 不足则正常搜，搜完入库

**Tech Stack:** Prisma, TypeScript, Vitest, LLM (Claude-via-model-factory)

---

## File Map

| File | Purpose |
|------|---------|
| `packages/shared/prisma/schema.prisma` | 新增 `SharedMaterial` model |
| `packages/shared/src/agents/tools/tag-extractor.ts` | LLM 从 search query 提取 tags |
| `packages/shared/src/agents/tools/material-cache.ts` | 缓存 lookup + LLM relevance check |
| `packages/shared/src/agents/nodes/research.ts` | 集成 cache lookup，修改搜索流程 |
| `packages/shared/src/agents/prompts/material-cache.ts` | LLM prompt for tag extraction & relevance check |
| `packages/shared/src/agents/prompts/research.ts` | 补充 prompt 注释 |
| `packages/shared/src/tools/index.ts` | 导出新工具 |
| `packages/shared/src/db/index.ts` | 检查是否需要导出新 Prisma model |
| `apps/worker/tests/unit/material-cache.test.ts` | 单元测试 |
| `apps/worker/tests/integration/material-cache-flow.test.ts` | 集成测试 |

---

## Task 1: Add SharedMaterial Prisma Model

**Files:**
- Modify: `packages/shared/prisma/schema.prisma:315-334` (append after SearchResult model)
- Modify: `packages/shared/src/db/index.ts` (add export if needed)

- [ ] **Step 1: Add SharedMaterial model to schema**

Open `packages/shared/prisma/schema.prisma` and append after the `SearchResult` model (line 334):

```prisma
// 共享素材库：跨 generation 复用的搜索结果
model SharedMaterial {
  id              String      @id @default(cuid())
  // 搜索Query原文
  query           String
  // LLM提取的标签（交集匹配用）
  tags            String[]    // e.g. ["react-hooks", "state-management", "性能优化"]

  // Bing搜索原始结果
  title           String
  url             String      @unique  // URL去重
  snippet         String
  sourceType      SourceType  @default(UNKNOWN)
  domainScore     Int         @default(0)
  isOfficial      Boolean     @default(false)

  // 缓存元数据
  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt
  lastUsedAt      DateTime    @default(now())  // 追踪使用频率
  useCount        Int         @default(0)      // 被复用次数

  // relevance check结果缓存（避免每次都调LLM）
  lastRelevanceCheckAt  DateTime?
  lastRelevanceResult   Boolean?       // true=仍relevant

  @@index([tags])
  @@index([lastUsedAt])
  @@index([url])
}
```

- [ ] **Step 2: Run Prisma migration**

Run: `cd packages/shared && npx prisma migrate dev --name add_shared_materials`
Expected: Migration file created, client regenerated

- [ ] **Step 3: Export SharedMaterial from db/index.ts**

Check `packages/shared/src/db/index.ts`. If it re-exports from Prisma client, no change needed. If manual, add:
```ts
export { SharedMaterial } from '@prisma/client';
```

- [ ] **Step 4: Commit**

```bash
cd /Users/wuww1/project/agent-content-platform
git add packages/shared/prisma/schema.prisma packages/shared/src/db/
npx prisma migrate dev --name add_shared_materials --root-dir packages/shared
git add packages/shared/prisma/migrations/
git commit -m "feat(db): add SharedMaterial model for shared search results cache"
```
> Note: If migration fails due to existing DB, use `prisma db push` for dev environments.

---

## Task 2: Build Tag Extraction Service

**Files:**
- Create: `packages/shared/src/agents/prompts/material-cache.ts`
- Create: `packages/shared/src/agents/tools/tag-extractor.ts`
- Test: `apps/worker/tests/unit/tag-extractor.test.ts`

- [ ] **Step 1: Write LLM prompt for tag extraction**

Create `packages/shared/src/agents/prompts/material-cache.ts`:

```typescript
/**
 * Prompt for extracting searchable tags from a search query.
 * Extracts 3-5 concise, lowercase, hyphen-separated tags covering:
 * - technology/framework names
 * - specific features or concepts
 * - use case or domain
 */
export const EXTRACT_TAGS_PROMPT = `Given a search query for an AI tutorial generation system, extract 3-5 concise, searchable tags that describe the topic.

Rules:
- Tags should be lowercase, hyphen-separated (e.g. "react-hooks", "state-management")
- Include technology names (e.g. "docker", "postgresql")
- Include key concepts (e.g. "authentication", "performance-optimization")
- Include the domain/use-case if apparent (e.g. "web-development", "api-design")
- Return ONLY a JSON array of strings, no explanation

Query: "{query}"

Tags:`;

/**
 * Prompt for LLM to quickly judge whether cached search results are still relevant
 * for a new search query. Returns a brief yes/no with reasoning.
 */
export const CHECK_RELEVANCE_PROMPT = `You are judging whether cached web search results are still useful for a new query.

Cached results (from query "{cachedQuery}"):
{results}

New query: "{newQuery}"

Consider:
1. Is the topic the same or very similar?
2. Are the cached results from the last few months likely still accurate?
3. Are there any signs the topic has changed significantly (e.g. version jumps, major breaking changes)?

Respond with a JSON object:
{{
  "relevant": true or false,
  "reason": "brief explanation in 1-2 sentences"
}}`;
```

- [ ] **Step 2: Write tag extractor**

Create `packages/shared/src/agents/tools/tag-extractor.ts`:

```typescript
import { getModel } from '../../core/model-factory.js';
import { extractTextFromContent } from '../utils.js';
import { EXTRACT_TAGS_PROMPT } from '../prompts/material-cache.js';
import { logger } from '../../core/logger.js';

const MAX_TAGS = 5;
const MIN_TAGS = 3;

/**
 * Extract 3-5 searchable tags from a search query string using LLM.
 */
export async function extractTagsFromQuery(query: string): Promise<string[]> {
  const prompt = EXTRACT_TAGS_PROMPT.replace('{query}', query);

  try {
    const response = await (await getModel({ temperature: 0 })).invoke(prompt);
    const content = extractTextFromContent(response.content);

    // Try parse JSON array
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      logger.warn({ query, content }, 'Failed to parse tags, using fallback');
      return fallbackTags(query);
    }

    const tags: unknown[] = JSON.parse(jsonMatch[0]);
    const validTags = tags
      .filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length <= 40)
      .slice(0, MAX_TAGS);

    if (validTags.length < MIN_TAGS) {
      const fallback = fallbackTags(query);
      return [...validTags, ...fallback].slice(0, MAX_TAGS);
    }

    logger.debug({ query, tags: validTags }, 'Extracted tags from query');
    return validTags;
  } catch (err) {
    logger.warn({ err, query }, 'Tag extraction failed, using fallback');
    return fallbackTags(query);
  }
}

/**
 * Simple keyword-based fallback when LLM extraction fails.
 */
function fallbackTags(query: string): string[] {
  const lower = query.toLowerCase();

  const knownTech = [
    'react', 'vue', 'angular', 'typescript', 'javascript', 'node.js',
    'python', 'go', 'rust', 'docker', 'kubernetes', 'postgresql', 'redis',
    'graphql', 'rest-api', 'authentication', 'tailwind', 'next.js',
  ];

  const matched = knownTech.filter((tech) => lower.includes(tech));
  if (matched.length >= 2) return matched.slice(0, MAX_TAGS);

  // Extract significant words (3+ chars, alphanumeric)
  const words = query.match(/\b[a-zA-Z][a-zA-Z0-9.-]{2,}\b/g) || [];
  const significant = words
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase()))
    .slice(0, MAX_TAGS);

  return significant.length >= MIN_TAGS ? significant : words.slice(0, MIN_TAGS);
}

const STOP_WORDS = new Set([
  'tutorial', 'guide', 'learn', 'best', 'practice', 'examples',
  'how', 'what', 'why', 'using', 'with', 'from', 'for',
  'official', 'documentation', 'site', 'github', 'com',
]);
```

- [ ] **Step 3: Write unit tests**

Create `apps/worker/tests/unit/tag-extractor.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { extractTagsFromQuery } from '@agent/shared/agents/tools/tag-extractor';

vi.mock('@agent/shared/core/model-factory', () => ({
  getModel: vi.fn().mockResolvedValue({
    invoke: vi.fn().mockResolvedValue({
      content: [
        { type: 'text', text: '["react-hooks", "state-management", "useeffect", "performance", "components"]' },
      ],
    }),
  }),
}));

describe('extractTagsFromQuery', () => {
  it('extracts tags from a valid query', async () => {
    const tags = await extractTagsFromQuery('React hooks best practices for state management');
    expect(tags).toHaveLength(5);
    expect(tags).toContain('react-hooks');
    expect(tags).toContain('state-management');
  });

  it('returns lowercase tags', async () => {
    const tags = await extractTagsFromQuery('Docker Kubernetes Deployment');
    tags.forEach((tag) => {
      expect(tag).toBe(tag.toLowerCase());
    });
  });
});
```

> Note: Write complete tests covering LLM success, parse failure, and fallback paths.

- [ ] **Step 4: Run tests**

Run: `cd apps/worker && npx vitest run tests/unit/tag-extractor.test.ts`
Expected: PASS (with mocked LLM)

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/agents/prompts/material-cache.ts packages/shared/src/agents/tools/tag-extractor.ts apps/worker/tests/unit/tag-extractor.test.ts
git commit -m "feat(search): add LLM-based tag extraction for material cache"
```

---

## Task 3: Build Material Cache Service

**Files:**
- Create: `packages/shared/src/agents/tools/material-cache.ts`
- Test: `apps/worker/tests/unit/material-cache.test.ts`

- [ ] **Step 1: Write material cache service**

Create `packages/shared/src/agents/tools/material-cache.ts`:

```typescript
import { getPrismaContext } from '../../core/prisma-context.js';
import { getModel } from '../../core/model-factory.js';
import { extractTagsFromQuery } from './tag-extractor.js';
import { extractTextFromContent } from '../utils.js';
import { CHECK_RELEVANCE_PROMPT } from '../prompts/material-cache.js';
import { logger } from '../../core/logger.js';
import { SharedMaterial, SourceType } from '@prisma/client';

export interface ScoredCacheEntry {
  material: SharedMaterial;
  tagOverlap: number; // number of matching tags
}

/**
 * Look up SharedMaterial entries that share tags with the given query.
 * Returns entries sorted by tag overlap (desc), limited to top 3.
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
    take: 20, // fetch more, then score locally
  });

  if (materials.length === 0) return [];

  // Score by tag overlap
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
 * Caches the result to avoid repeated LLM calls.
 */
export async function checkCacheRelevance(
  cachedMaterial: SharedMaterial,
  newQuery: string
): Promise<RelevanceCheckResult> {
  const now = new Date();

  // If checked recently (within 7 days), reuse cached result
  const cacheTTL = 7 * 24 * 60 * 60 * 1000;
  if (
    cachedMaterial.lastRelevanceCheckAt &&
    now.getTime() - cachedMaterial.lastRelevanceCheckAt.getTime() < cacheTTL &&
    cachedMaterial.lastRelevanceResult !== null
  ) {
    logger.debug(
      { materialId: cachedMaterial.id, cachedResult: cachedMaterial.lastRelevanceResult },
      'Using cached relevance result'
    );
    return {
      relevant: cachedMaterial.lastRelevanceResult!,
      reason: 'cached (within TTL)',
    };
  }

  // Call LLM for relevance check
  const resultsSummary = cachedMaterial.snippet.slice(0, 300);
  const prompt = CHECK_RELEVANCE_PROMPT
    .replace('{cachedQuery}', cachedMaterial.query)
    .replace('{results}', resultsSummary)
    .replace('{newQuery}', newQuery);

  try {
    const response = await (await getModel({ temperature: 0 })).invoke(prompt);
    const content = extractTextFromContent(response.content);

    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      logger.warn({ content }, 'Failed to parse relevance check response');
      return { relevant: true, reason: 'parse failed, default to relevant' };
    }

    const parsed = JSON.parse(jsonMatch[0]) as { relevant: boolean; reason: string };

    // Update cache
    await getPrismaContext().sharedMaterial.update({
      where: { id: cachedMaterial.id },
      data: {
        lastRelevanceCheckAt: now,
        lastRelevanceResult: parsed.relevant,
      },
    });

    return { relevant: parsed.relevant, reason: parsed.reason };
  } catch (err) {
    logger.warn({ err }, 'Relevance check failed, default to relevant');
    return { relevant: true, reason: 'LLM error, default to relevant' };
  }
}

export interface CacheHit {
  material: SharedMaterial;
  tagOverlap: number;
  relevance: RelevanceCheckResult;
}

/**
 * Full cache lookup + relevance check pipeline.
 * Returns null if no usable cache hit found.
 */
export async function getCacheHit(
  query: string
): Promise<CacheHit | null> {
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
```

- [ ] **Step 2: Write unit tests**

Create `apps/worker/tests/unit/material-cache.test.ts` with tests for:
- `lookupCacheByTags`: returns empty on no match, sorted by overlap
- `checkCacheRelevance`: uses TTL cache, calls LLM when stale
- `getCacheHit`: returns first relevant candidate

> Note: Mock Prisma client and LLM model in all tests.

- [ ] **Step 3: Run tests**

Run: `cd apps/worker && npx vitest run tests/unit/material-cache.test.ts`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add packages/shared/src/agents/tools/material-cache.ts apps/worker/tests/unit/material-cache.test.ts
git commit -m "feat(search): add material cache service with tag lookup and LLM relevance check"
```

---

## Task 4: Integrate Cache into researchNode

**Files:**
- Modify: `packages/shared/src/agents/nodes/research.ts:1-12`, `99-145`
- Modify: `packages/shared/src/agents/prompts/research.ts` (add comment)
- Modify: `packages/shared/src/tools/index.ts`

- [ ] **Step 1: Add imports and cache lookup before Bing call**

In `packages/shared/src/agents/nodes/research.ts`, add imports:

```typescript
import { getCacheHit } from '../tools/material-cache.js';
import { saveToSharedCache } from '../tools/material-cache.js'; // defined in Step 2
```

Find the search execution block (around line 98-99). Replace:

```typescript
// 执行搜索
const searchResults = await webSearch(searchQueries);
```

With:

```typescript
// ========== 共享素材库缓存查询 ==========
// 先尝试从缓存获取（按标签匹配 + LLM relevance check）
const allCachedResults: typeof searchResults = [];
let usedCache = false;

for (const sq of searchQueries) {
  const cacheHit = await getCacheHit(sq.query);
  if (cacheHit) {
    allCachedResults.push({
      title: cacheHit.material.title,
      url: cacheHit.material.url,
      snippet: cacheHit.material.snippet,
    });
    // 更新使用统计
    await getPrismaContext().sharedMaterial.update({
      where: { id: cacheHit.material.id },
      data: {
        lastUsedAt: new Date(),
        useCount: { increment: 1 },
      },
    });
    usedCache = true;
  }
}

// 只有未命中缓存的查询才调Bing
const uncachedQueries = usedCache
  ? searchQueries.filter((sq) => {
      // 简化：只要有任何一个缓存命中，就认为query足够覆盖
      return false; // 完整实现见 Step 3
    })
  : searchQueries;

const freshResults = uncachedQueries.length > 0
  ? await webSearch(uncachedQueries)
  : [];

const searchResults = [...allCachedResults, ...freshResults];
// ========== 缓存查询结束 ==========
```

- [ ] **Step 2: Add saveToSharedCache function to material-cache.ts**

Append to `packages/shared/src/agents/tools/material-cache.ts`:

```typescript
/**
 * Save Bing search results to the shared cache, tagged with query tags.
 * Called after every Bing API call so cache grows over time.
 */
export async function saveToSharedCache(
  query: string,
  results: Array<{ title: string; url: string; snippet: string; sourceType?: SourceType; domainScore?: number; isOfficial?: boolean }>
): Promise<void> {
  if (results.length === 0) return;

  const tags = await extractTagsFromQuery(query);

  await getPrismaContext().$executeRaw`
    INSERT INTO "SharedMaterial" (
      "id", "query", "tags", "title", "url", "snippet",
      "sourceType", "domainScore", "isOfficial",
      "createdAt", "updatedAt", "lastUsedAt", "useCount"
    )
    SELECT
      gen_random_uuid()::text,
      ${query},
      ${tags},
      sr.title,
      sr.url,
      sr.snippet,
      COALESCE(sr."sourceType", 'UNKNOWN'::"SourceType"),
      COALESCE(sr."domainScore", 0),
      COALESCE(sr."isOfficial", false),
      NOW(),
      NOW(),
      NOW(),
      0
    FROM (SELECT unnest(${results}::json[]) AS sr) AS sr
    ON CONFLICT ("url") DO UPDATE SET
      "updatedAt" = NOW(),
      "tags" = (
        SELECT ARRAY(SELECT DISTINCT unnest(
          COALESCE("SharedMaterial"."tags", ARRAY[]::text[]) ||
          EXCLUDED."tags"
        )) FROM "SharedMaterial" WHERE "SharedMaterial"."url" = EXCLUDED."url"
      )
  `;

  logger.info({ query, count: results.length, tags }, 'Saved results to shared cache');
}
```

> Note: The raw SQL upsert handles URL deduplication and tag merging. If `$executeRaw` syntax has issues with your Prisma version, use individual `upsert` calls in a loop.

Also add to the imports at top of material-cache.ts:
```typescript
import { SourceType } from '@prisma/client';
```

- [ ] **Step 3: Fix the uncachedQueries logic**

The logic in Step 1 is incomplete. Replace the simplified block with:

```typescript
// 追踪哪些URL已在缓存中
const cachedUrls = new Set<string>();

// 对每个query检查缓存
const uncachedQueries: SearchQuery[] = [];
const cachedResults: SearchResult[] = [];

for (const sq of searchQueries) {
  const cacheHit = await getCacheHit(sq.query);
  if (cacheHit && !cachedUrls.has(cacheHit.material.url)) {
    cachedResults.push({
      title: cacheHit.material.title,
      url: cacheHit.material.url,
      snippet: cacheHit.material.snippet,
    });
    cachedUrls.add(cacheHit.material.url);

    // 更新使用统计
    await getPrismaContext().sharedMaterial.update({
      where: { id: cacheHit.material.id },
      data: {
        lastUsedAt: new Date(),
        useCount: { increment: 1 },
      },
    });
  } else {
    uncachedQueries.push(sq);
  }
}

logger.info(
  { total: searchQueries.length, fromCache: cachedResults.length, toBing: uncachedQueries.length },
  'Cache lookup completed'
);

// 只对未命中缓存的查询调Bing
const freshResults = uncachedQueries.length > 0
  ? await webSearch(uncachedQueries)
  : [];

// 合并结果（去重）
const allResults = [...cachedResults, ...freshResults.filter((r) => !cachedUrls.has(r.url))];

// Bing结果写入共享缓存
if (freshResults.length > 0) {
  const scoredForCache = scoreSearchResults(
    freshResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet })),
    state.topic
  );
  // 每个query的Bing结果单独存，便于后续按query-tag匹配
  for (const sq of uncachedQueries) {
    const sqResults = scoredForCache.filter((r) =>
      freshResults.some((fr) => fr.url === r.url)
    );
    if (sqResults.length > 0) {
      await saveToSharedCache(sq.query, sqResults);
    }
  }
}
```

- [ ] **Step 4: Add saveToSharedCache import**

In `research.ts`, update the material-cache import:
```typescript
import { getCacheHit, saveToSharedCache } from '../tools/material-cache.js';
```

- [ ] **Step 5: Update searchResults reference**

After the cache block, the variable `searchResults` is now `allResults`. Update references to use `allResults` in the scoring block (line 101-111 in original):

```typescript
// 对结果进行可信度评分和相关性计算
const scoredResults = scoreSearchResults(
  allResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet })),
  state.topic
);
```

- [ ] **Step 6: Add comment to research prompt**

In `packages/shared/src/agents/prompts/research.ts`, add a comment at the top:
```typescript
/**
 * Prompt templates for the research phase.
 * Note: Search results may come from shared materials cache before Bing is called.
 * See: material-cache.ts and tag-extractor.ts
 */
```

- [ ] **Step 7: Export new tools**

Check `packages/shared/src/tools/index.ts` — if it re-exports agents tools, add `material-cache` exports there. Otherwise check `packages/shared/src/agents/index.ts`.

- [ ] **Step 8: Run type check**

Run: `cd packages/shared && npx tsc --noEmit`
Expected: No errors (may need `getModel` mock in vitest setup)

- [ ] **Step 9: Commit**

```bash
git add packages/shared/src/agents/nodes/research.ts packages/shared/src/agents/tools/material-cache.ts packages/shared/src/agents/prompts/research.ts packages/shared/src/tools/index.ts
git commit -m "feat(search): integrate shared materials cache into researchNode"
```

---

## Task 5: Write Integration Test

**Files:**
- Create: `apps/worker/tests/integration/material-cache-flow.test.ts`

- [ ] **Step 1: Write end-to-end flow test**

Create `apps/worker/tests/integration/material-cache-flow.test.ts`:

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {Researcher} from '@agent/shared/agents/nodes/research';
import { getCacheHit } from '@agent/shared/agents/tools/material-cache';
import { saveToSharedCache } from '@agent/shared/agents/tools/material-cache';
import { setupIntegrationEnv, cleanupIntegrationEnv } from './setup';

describe('Shared Materials Cache Flow', () => {
  beforeAll(async () => {
    await setupIntegrationEnv();
  });

  afterAll(async () => {
    await cleanupIntegrationEnv();
  });

  it('saves Bing results to shared cache after first search', async () => {
    // 直接写一条缓存记录（模拟已搜过）
    await saveToSharedCache('React hooks tutorial', [
      {
        title: 'React Hooks Guide',
        url: 'https://react.dev/reference/react',
        snippet: 'Official React hooks documentation',
        sourceType: 'OFFICIAL',
        domainScore: 95,
        isOfficial: true,
      },
    ]);

    // 下次相同/相似查询应该命中
    const hit = await getCacheHit('React hooks best practices');
    expect(hit).not.toBeNull();
    expect(hit!.material.url).toBe('https://react.dev/reference/react');
  });
});
```

- [ ] **Step 2: Run integration tests**

Run: `cd apps/worker && npx vitest run tests/integration/material-cache-flow.test.ts`
Expected: PASS (requires real DB via integration config)

- [ ] **Step 3: Commit**

```bash
git add apps/worker/tests/integration/material-cache-flow.test.ts
git commit -m "test: add integration tests for shared materials cache flow"
```

---

## Task 6: Add Cache Stats API (Optional - Skip if Time Constrained)

If you want observability into cache hit rate, add a simple query to the existing API:

- [ ] Find the existing API route for generation status (likely `apps/web/src/app/api/`)
- Add `GET /api/generations/:id/cache-stats` returning:
  - `totalMaterials`: count of SharedMaterial entries
  - `topTags`: most used tags by useCount
  - `recentHits`: cache hits in last 7 days

---

## Self-Review Checklist

- [ ] `SharedMaterial` table has URL unique constraint (no duplicate Bing results)
- [ ] Tag extraction has LLM + keyword fallback (never fails open)
- [ ] LLM relevance check has TTL cache (7 days) to avoid repeated calls
- [ ] `researchNode` still passes all existing tests after modification
- [ ] `saveToSharedCache` is called after every Bing API call (cache grows)
- [ ] All new functions have unit tests with mocked LLM/Prisma
- [ ] Integration test covers the full flow: save → lookup → hit

If any item is unchecked, add a task to address it before completion.
