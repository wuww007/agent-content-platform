import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SourceType } from '@prisma/client';

// ---------------------------------------------------------------------------
// Mock shared dependencies
// ---------------------------------------------------------------------------

const mockPrismaClient = {
  sharedMaterial: {
    findMany: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    findUnique: vi.fn(),
  },
};

vi.mock('@agent/shared/db', () => ({
  prisma: mockPrismaClient,
}));

vi.mock('@agent/shared/core/prisma-context', () => ({
  getPrismaContext: () => mockPrismaClient,
  setPrismaContext: vi.fn(),
  hasPrismaContext: vi.fn().mockReturnValue(true),
}));

vi.mock('@agent/shared/core/model-factory', () => ({
  getModel: vi.fn(),
}));

vi.mock('@agent/shared/agents/tools/tag-extractor', () => ({
  extractTagsFromQuery: vi.fn(),
}));

vi.mock('@agent/shared/core/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  },
}));

import {
  lookupCacheByTags,
  checkCacheRelevance,
  getCacheHit,
  saveToSharedCache,
} from '@agent/shared/agents/tools/material-cache';
import { getModel } from '@agent/shared/core/model-factory';
import { extractTagsFromQuery } from '@agent/shared/agents/tools/tag-extractor';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMaterial(overrides: Partial<{
  id: string; query: string; tags: string[]; title: string;
  url: string; snippet: string; sourceType: SourceType;
  domainScore: number; isOfficial: boolean;
  lastRelevanceCheckAt: Date | null; lastRelevanceResult: boolean | null;
}> = {}) {
  return {
    id: 'mat-1',
    query: 'React hooks tutorial',
    tags: ['react', 'hooks', 'state-management'],
    title: 'React Hooks Guide',
    url: 'https://react.dev/hooks',
    snippet: 'A comprehensive guide to React hooks.',
    sourceType: SourceType.OFFICIAL,
    domainScore: 10,
    isOfficial: true,
    lastRelevanceCheckAt: null,
    lastRelevanceResult: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// lookupCacheByTags
// ---------------------------------------------------------------------------

describe('lookupCacheByTags', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractTagsFromQuery).mockResolvedValue(['react', 'hooks']);
  });

  it('returns empty array when no tags can be extracted', async () => {
    vi.mocked(extractTagsFromQuery).mockResolvedValue([]);
    const result = await lookupCacheByTags('random query');
    expect(result).toEqual([]);
  });

  it('returns empty array when findMany finds nothing', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([]);
    const result = await lookupCacheByTags('react hooks');
    expect(result).toEqual([]);
  });

  it('filters to entries with at least one overlapping tag', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([
      makeMaterial({ id: 'a', tags: ['react', 'hooks'] }),     // overlap=2
      makeMaterial({ id: 'b', tags: ['react', 'vue'] }),       // overlap=1
      makeMaterial({ id: 'c', tags: ['vue', 'angular'] }),     // overlap=0 (filtered)
    ]);

    const result = await lookupCacheByTags('react hooks');

    expect(result).toHaveLength(2);
    expect(result[0].tagOverlap).toBe(2);
    expect(result[1].tagOverlap).toBe(1);
  });

  it('sorts by tag overlap descending', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([
      makeMaterial({ id: 'low',    tags: ['python'] }),                          // overlap=0
      makeMaterial({ id: 'high',  tags: ['react', 'hooks', 'typescript'] }),   // overlap=2
      makeMaterial({ id: 'medium', tags: ['react'] }),                          // overlap=1
    ]);

    const result = await lookupCacheByTags('react hooks');

    expect(result[0].tagOverlap).toBeGreaterThan(result[1].tagOverlap);
    // low (overlap=0) is filtered out; high (overlap=2) comes before medium (overlap=1)
  });

  it('limits results to topK (default 3)', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([
      makeMaterial({ id: 'a', tags: ['react'] }),
      makeMaterial({ id: 'b', tags: ['react'] }),
      makeMaterial({ id: 'c', tags: ['react'] }),
      makeMaterial({ id: 'd', tags: ['react'] }),
      makeMaterial({ id: 'e', tags: ['react'] }),
    ]);

    const result = await lookupCacheByTags('react', 3);
    expect(result).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// checkCacheRelevance
// ---------------------------------------------------------------------------

describe('checkCacheRelevance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns cached result within TTL without calling LLM', async () => {
    const recentCheck = new Date(Date.now() - 1 * 60 * 60 * 1000); // 1 hour ago
    const material = makeMaterial({
      lastRelevanceCheckAt: recentCheck,
      lastRelevanceResult: true,
    });

    const result = await checkCacheRelevance(material, 'new query');

    expect(result.relevant).toBe(true);
    expect(result.reason).toBe('cached (within TTL)');
    expect(vi.mocked(getModel)).not.toHaveBeenCalled();
  });

  it('calls LLM when cache is stale (TTL expired)', async () => {
    const staleCheck = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000); // 8 days ago
    const material = makeMaterial({
      lastRelevanceCheckAt: staleCheck,
      lastRelevanceResult: null,
    });
    vi.mocked(getModel).mockResolvedValueOnce({
      invoke: vi.fn().mockResolvedValue({ content: JSON.stringify({ relevant: false, reason: 'topic changed' }) }),
    } as any);
    vi.mocked(mockPrismaClient.sharedMaterial.update).mockResolvedValue({} as any);

    const result = await checkCacheRelevance(material, 'new query');

    expect(result.relevant).toBe(false);
    expect(result.reason).toBe('topic changed');
    expect(vi.mocked(getModel)).toHaveBeenCalled();
    expect(vi.mocked(mockPrismaClient.sharedMaterial.update)).toHaveBeenCalledWith({
      where: { id: material.id },
      data: expect.objectContaining({
        lastRelevanceCheckAt: expect.any(Date),
        lastRelevanceResult: false,
      }),
    });
  });

  it('calls LLM when lastRelevanceCheckAt is null', async () => {
    const material = makeMaterial({ lastRelevanceCheckAt: null, lastRelevanceResult: null });
    vi.mocked(getModel).mockResolvedValueOnce({
      invoke: vi.fn().mockResolvedValue({ content: JSON.stringify({ relevant: true, reason: 'still relevant' }) }),
    } as any);
    vi.mocked(mockPrismaClient.sharedMaterial.update).mockResolvedValue({} as any);

    const result = await checkCacheRelevance(material, 'new query');

    expect(result.relevant).toBe(true);
    expect(result.reason).toBe('still relevant');
    expect(vi.mocked(getModel)).toHaveBeenCalled();
  });

  it('defaults to relevant when LLM response parsing fails', async () => {
    const material = makeMaterial({ lastRelevanceCheckAt: null, lastRelevanceResult: null });
    vi.mocked(getModel).mockResolvedValueOnce({
      invoke: vi.fn().mockResolvedValue({ content: 'not valid json' }),
    } as any);

    const result = await checkCacheRelevance(material, 'new query');

    expect(result.relevant).toBe(true);
    expect(result.reason).toBe('parse failed, default to relevant');
  });

  it('defaults to relevant when LLM throws', async () => {
    const material = makeMaterial({ lastRelevanceCheckAt: null, lastRelevanceResult: null });
    vi.mocked(getModel).mockRejectedValueOnce(new Error('Model unavailable'));

    const result = await checkCacheRelevance(material, 'new query');

    expect(result.relevant).toBe(true);
    expect(result.reason).toBe('LLM error, default to relevant');
  });
});

// ---------------------------------------------------------------------------
// getCacheHit
// ---------------------------------------------------------------------------

describe('getCacheHit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractTagsFromQuery).mockResolvedValue(['react']);
  });

  it('returns first relevant candidate', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([
      makeMaterial({ id: 'a', tags: ['react'] }),
      makeMaterial({ id: 'b', tags: ['react'] }),
    ]);
    // First call: irrelevant; second call: relevant
    vi.mocked(getModel)
      .mockResolvedValueOnce({
        invoke: vi.fn().mockResolvedValue({ content: JSON.stringify({ relevant: false, reason: 'not relevant' }) }),
      } as any)
      .mockResolvedValueOnce({
        invoke: vi.fn().mockResolvedValue({ content: JSON.stringify({ relevant: true, reason: 'still useful' }) }),
      } as any);
    vi.mocked(mockPrismaClient.sharedMaterial.update).mockResolvedValue({} as any);

    const hit = await getCacheHit('react query');

    expect(hit).not.toBeNull();
    expect(hit!.material.id).toBe('b');
    expect(hit!.relevance.relevant).toBe(true);
  });

  it('returns null when no candidates are found', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([]);

    const hit = await getCacheHit('react query');

    expect(hit).toBeNull();
  });

  it('returns null when all candidates are irrelevant', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([
      makeMaterial({ id: 'a', tags: ['react'] }),
      makeMaterial({ id: 'b', tags: ['react'] }),
    ]);
    // Both calls return irrelevant
    vi.mocked(getModel).mockResolvedValue({
      invoke: vi.fn().mockResolvedValue({ content: JSON.stringify({ relevant: false, reason: 'outdated' }) }),
    } as any);
    vi.mocked(mockPrismaClient.sharedMaterial.update).mockResolvedValue({} as any);

    const hit = await getCacheHit('react query');

    expect(hit).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// saveToSharedCache
// ---------------------------------------------------------------------------

describe('saveToSharedCache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractTagsFromQuery).mockResolvedValue(['react', 'hooks']);
  });

  it('does nothing when results array is empty', async () => {
    await saveToSharedCache('react hooks', []);
    expect(vi.mocked(mockPrismaClient.sharedMaterial.findUnique)).not.toHaveBeenCalled();
    expect(vi.mocked(mockPrismaClient.sharedMaterial.upsert)).not.toHaveBeenCalled();
  });

  it('upserts with merged tags for a new URL (no existing entry)', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findUnique).mockResolvedValue(null);
    vi.mocked(mockPrismaClient.sharedMaterial.upsert).mockResolvedValue({} as any);

    await saveToSharedCache('react hooks', [
      { title: 'React Guide', url: 'https://react.dev', snippet: 'React guide snippet' },
    ]);

    expect(vi.mocked(mockPrismaClient.sharedMaterial.upsert)).toHaveBeenCalledWith({
      where: { url: 'https://react.dev' },
      create: expect.objectContaining({
        query: 'react hooks',
        tags: ['react', 'hooks'],
        title: 'React Guide',
        url: 'https://react.dev',
        snippet: 'React guide snippet',
        sourceType: SourceType.UNKNOWN,
        domainScore: 0,
        isOfficial: false,
        useCount: 0,
      }),
      update: expect.objectContaining({ tags: ['react', 'hooks'] }),
    });
  });

  it('merges tags with existing entry (union, no duplicates)', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findUnique).mockResolvedValue({
      tags: ['react', 'typescript'],
    } as any);
    vi.mocked(mockPrismaClient.sharedMaterial.upsert).mockResolvedValue({} as any);

    await saveToSharedCache('react hooks', [
      { title: 'React Guide', url: 'https://react.dev', snippet: 'snippet' },
    ]);

    const upsertCall = vi.mocked(mockPrismaClient.sharedMaterial.upsert).mock.calls[0][0] as any;
    const mergedTags = upsertCall.create.tags;
    expect(mergedTags).toContain('react');
    expect(mergedTags).toContain('typescript');
    expect(mergedTags).toContain('hooks');
    // no duplicates
    expect(new Set(mergedTags).size).toBe(mergedTags.length);
  });

  it('uses provided sourceType, domainScore, and isOfficial when supplied', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findUnique).mockResolvedValue(null);
    vi.mocked(mockPrismaClient.sharedMaterial.upsert).mockResolvedValue({} as any);

    await saveToSharedCache('react hooks', [
      {
        title: 'Official React',
        url: 'https://react.dev/official',
        snippet: 'Official snippet',
        sourceType: SourceType.OFFICIAL,
        domainScore: 10,
        isOfficial: true,
      },
    ]);

    const createArgs = (vi.mocked(mockPrismaClient.sharedMaterial.upsert).mock.calls[0][0] as any).create;
    expect(createArgs.sourceType).toBe(SourceType.OFFICIAL);
    expect(createArgs.domainScore).toBe(10);
    expect(createArgs.isOfficial).toBe(true);
  });

  it('handles multiple results, one upsert per result', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findUnique).mockResolvedValue(null);
    vi.mocked(mockPrismaClient.sharedMaterial.upsert).mockResolvedValue({} as any);

    await saveToSharedCache('react hooks', [
      { title: 'A', url: 'https://a.com', snippet: 'a' },
      { title: 'B', url: 'https://b.com', snippet: 'b' },
      { title: 'C', url: 'https://c.com', snippet: 'c' },
    ]);

    expect(vi.mocked(mockPrismaClient.sharedMaterial.upsert)).toHaveBeenCalledTimes(3);
  });

  it('logs warning and continues if upsert throws', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findUnique).mockResolvedValue(null);
    // First upsert fails, second succeeds
    vi.mocked(mockPrismaClient.sharedMaterial.upsert)
      .mockRejectedValueOnce(new Error('DB error'))
      .mockResolvedValueOnce({} as any);
    const { logger } = await import('@agent/shared/core/logger');

    await saveToSharedCache('react hooks', [
      { title: 'A', url: 'https://a.com', snippet: 'a' },
      { title: 'B', url: 'https://b.com', snippet: 'b' },
    ]);

    expect(vi.mocked(logger.warn)).toHaveBeenCalled();
    // Second result should still be attempted
    expect(vi.mocked(mockPrismaClient.sharedMaterial.upsert)).toHaveBeenCalledTimes(2);
  });
});
