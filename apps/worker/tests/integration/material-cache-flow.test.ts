import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { setPrismaContext } from '@agent/shared/core/prisma-context';
import { getCacheHit, saveToSharedCache, lookupCacheByTags } from '@agent/shared/agents/tools/material-cache';
import { SourceType } from '@prisma/client';
import {
  setupIntegrationTests,
  teardownIntegrationTests,
} from './setup.js';

// Mock both tag-extractor and model-factory so the full cache pipeline is deterministic.
// extractTagsFromQuery uses query-derived tags so save+lookup share the same tags.
// getModel is mocked so checkCacheRelevance doesn't hit the real LLM.
vi.mock('@agent/shared/agents/tools/tag-extractor', () => {
  function tagsFromQuery(query: string): string[] {
    const stop = new Set(['a', 'an', 'the', 'for', 'and', 'or', 'to', 'of', 'in', 'on']);
    return query
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z0-9]/g, ''))
      .filter((w) => w.length > 2 && !stop.has(w))
      .slice(0, 5);
  }
  return { extractTagsFromQuery: (q: string) => Promise.resolve(tagsFromQuery(q)) };
});

vi.mock('@agent/shared/core/model-factory', () => ({
  getModel: vi.fn().mockResolvedValue({
    invoke: vi.fn().mockResolvedValue({ content: JSON.stringify({ relevant: true, reason: 'mocked relevant' }) }),
  }),
}));

vi.mock('@agent/shared/core/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

describe('Shared Materials Cache Flow', () => {
  beforeAll(async () => {
    try {
      await setupIntegrationTests();
    } catch (err) {
      if (err instanceof Error && err.message.includes('Cannot connect to PostgreSQL')) {
        console.warn('Skipping integration tests: PostgreSQL not available');
        return;
      }
      throw err;
    }
  }, 30000);

  afterAll(async () => {
    await teardownIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    // Set up Prisma context for the cache tools
    try {
      const { getTestPrisma } = await import('./setup.js');
      setPrismaContext(getTestPrisma());
    } catch {
      // Prisma context already set, skip
    }

    // Clean SharedMaterial table before each test
    try {
      const { getTestPrisma } = await import('./setup.js');
      const prisma = getTestPrisma();
      await prisma.sharedMaterial.deleteMany();
    } catch {
      // table might not exist if DB not available
    }
  });

  it('saves web search results to shared cache and retrieves them', async () => {
    const results = [
      {
        title: 'React Hooks Guide',
        url: 'https://react.dev/reference/hooks',
        snippet: 'Official React hooks documentation',
        sourceType: SourceType.OFFICIAL,
        domainScore: 95,
        isOfficial: true,
        tags: ['react', 'hooks', 'tutorial'],
      },
      {
        title: 'React useState Tutorial',
        url: 'https://react.dev/learn/managing-state',
        snippet: 'Managing state with useState',
        sourceType: SourceType.EDUCATIONAL,
        domainScore: 80,
        isOfficial: false,
        tags: ['react', 'hooks', 'state'],
      },
    ];

    await saveToSharedCache('React hooks tutorial', results);

    // Lookup by tag should find the cached results
    const cached = await lookupCacheByTags('React hooks tutorial', 5);
    expect(cached.length).toBeGreaterThan(0);
    expect(cached.some((c) => c.material.url === 'https://react.dev/reference/hooks')).toBe(true);
  });

  it('returns cache hit for a similar query', async () => {
    // Pre-populate cache with shared tags between saved query and lookup query
    await saveToSharedCache('Docker Compose deployment', [
      {
        title: 'Docker Compose Docs',
        url: 'https://docs.docker.com/compose/',
        snippet: 'Docker Compose documentation',
        sourceType: SourceType.OFFICIAL,
        domainScore: 95,
        isOfficial: true,
        tags: ['docker', 'compose', 'deployment'],
      },
    ]);

    // 'Docker Compose best practices' extracts to ['docker', 'compose', 'best', 'practices']
    // which overlaps with ['docker', 'compose', 'deployment'] via 'docker' and 'compose'
    const hit = await getCacheHit('Docker Compose best practices');
    expect(hit).not.toBeNull();
    expect(hit!.material.url).toBe('https://docs.docker.com/compose/');
  });

  it('returns null when no relevant cache entry exists', async () => {
    const hit = await getCacheHit('completely unrelated topic xyz123');
    // Either null (no candidates) or irrelevant (not relevant)
    // Either is acceptable - the key is it doesn't crash
    expect(hit === null || !hit.relevance.relevant).toBeTruthy();
  });
});
