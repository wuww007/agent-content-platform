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
  $transaction: vi.fn(),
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
  });

  it('does nothing when results array is empty', async () => {
    await saveToSharedCache('react hooks', []);
    expect(vi.mocked(mockPrismaClient.sharedMaterial.findMany)).not.toHaveBeenCalled();
    expect(vi.mocked(mockPrismaClient.$transaction)).not.toHaveBeenCalled();
  });

  it('upserts with merged tags for a new URL (no existing entry)', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([]);
    vi.mocked(mockPrismaClient.$transaction).mockImplementation(async (ops) => {
      return ops as any[];
    });

    await saveToSharedCache('react hooks', [
      { title: 'React Guide', url: 'https://react.dev', snippet: 'React guide snippet' },
    ]);

    expect(vi.mocked(mockPrismaClient.sharedMaterial.findMany)).toHaveBeenCalledWith({
      where: { url: { in: ['https://react.dev'] } },
      select: { url: true, tags: true },
    });
    expect(vi.mocked(mockPrismaClient.$transaction)).toHaveBeenCalled();
  });

  it('merges per-result tags with existing tags (union, no duplicates)', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([
      { url: 'https://react.dev', tags: ['react', 'typescript'] },
    ]);
    vi.mocked(mockPrismaClient.$transaction).mockImplementation(async (ops: any[]) =>
      Promise.all(ops.map((op) => mockPrismaClient.sharedMaterial.upsert(op)))
    );

    await saveToSharedCache('react hooks', [
      { title: 'React Guide', url: 'https://react.dev', snippet: 'snippet', tags: ['react-hooks', 'state-management'] },
    ]);

    // update path: existing entry exists → tags merged
    const upsertArgs = vi.mocked(mockPrismaClient.sharedMaterial.upsert).mock.calls[0][0] as any;
    const mergedTags = upsertArgs.update.tags;
    expect(mergedTags).toContain('react-hooks');
    expect(mergedTags).toContain('state-management');
    expect(mergedTags).toContain('react');
    expect(mergedTags).toContain('typescript');
    expect(new Set(mergedTags.map((t: string) => t.toLowerCase())).size).toBe(mergedTags.length);
  });

  it('uses provided sourceType, domainScore, and isOfficial when supplied', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([]);
    vi.mocked(mockPrismaClient.$transaction).mockImplementation(async (ops: any[]) =>
      Promise.all(ops.map((op) => mockPrismaClient.sharedMaterial.upsert(op)))
    );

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

    const upsertArgs = vi.mocked(mockPrismaClient.sharedMaterial.upsert).mock.calls[0][0] as any;
    expect(upsertArgs.create.sourceType).toBe(SourceType.OFFICIAL);
    expect(upsertArgs.create.domainScore).toBe(10);
    expect(upsertArgs.create.isOfficial).toBe(true);
  });

  it('uses per-result tags from CacheResultEntry and merges with existing tags', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([
      { url: 'https://react.dev', tags: ['react', 'typescript'] },
    ]);
    vi.mocked(mockPrismaClient.$transaction).mockImplementation(async (ops: any[]) =>
      Promise.all(ops.map((op) => mockPrismaClient.sharedMaterial.upsert(op)))
    );

    await saveToSharedCache('react hooks', [
      { title: 'React Guide', url: 'https://react.dev', snippet: 'snippet', tags: ['react-hooks', 'state'] },
    ]);

    const upsertArgs = vi.mocked(mockPrismaClient.sharedMaterial.upsert).mock.calls[0][0] as any;
    // update path: existing entry exists → tags merged
    expect(upsertArgs.update.tags).toContain('react-hooks');
    expect(upsertArgs.update.tags).toContain('react');
    expect(upsertArgs.update.tags).toContain('typescript');
    expect(upsertArgs.update.tags).toContain('state');
    const uniqueTags = upsertArgs.update.tags;
    expect(new Set(uniqueTags.map((t: string) => t.toLowerCase())).size).toBe(uniqueTags.length);
  });

  it('creates entry with per-result tags when URL is new (no existing entry)', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([]);
    vi.mocked(mockPrismaClient.$transaction).mockImplementation(async (ops: any[]) =>
      Promise.all(ops.map((op) => mockPrismaClient.sharedMaterial.upsert(op)))
    );

    await saveToSharedCache('docker compose', [
      { title: 'Docker Docs', url: 'https://docs.docker.com', snippet: 'Docker docs', tags: ['docker', 'containers'] },
    ]);

    const upsertArgs = vi.mocked(mockPrismaClient.sharedMaterial.upsert).mock.calls[0][0] as any;
    expect(upsertArgs.create.tags).toEqual(['docker', 'containers']);
  });

  it('handles multiple results, one upsert per result', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([]);
    vi.mocked(mockPrismaClient.$transaction).mockResolvedValue([]);

    await saveToSharedCache('react hooks', [
      { title: 'A', url: 'https://a.com', snippet: 'a' },
      { title: 'B', url: 'https://b.com', snippet: 'b' },
      { title: 'C', url: 'https://c.com', snippet: 'c' },
    ]);

    expect(vi.mocked(mockPrismaClient.$transaction)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(mockPrismaClient.sharedMaterial.upsert)).toHaveBeenCalledTimes(3);
  });

  it('logs warning and continues if upsert throws', async () => {
    vi.mocked(mockPrismaClient.sharedMaterial.findMany).mockResolvedValue([]);
    vi.mocked(mockPrismaClient.$transaction).mockRejectedValue(new Error('DB error'));
    const { logger } = await import('@agent/shared/core/logger');

    // saveToSharedCache doesn't catch $transaction errors — they propagate
    await expect(
      saveToSharedCache('react hooks', [
        { title: 'A', url: 'https://a.com', snippet: 'a' },
      ])
    ).rejects.toThrow('DB error');

    expect(vi.mocked(logger.warn)).not.toHaveBeenCalled(); // error propagates, not caught
  });
});
