import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  lookupCacheByTags,
  checkCacheRelevance,
  getCacheHit,
  saveToSharedCache,
} from '../../../src/agents/tools/material-cache.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { SourceType } from '@prisma/client';

const mockInvoke = vi.hoisted(() => vi.fn());
const mockExtractTags = vi.hoisted(() => vi.fn());

vi.mock('../../../src/core/llm-tools.js', () => ({
  createGLMCacheRelevanceLLM: vi.fn().mockReturnValue({ invoke: mockInvoke }),
}));

vi.mock('../../../src/agents/utils.js', () => ({
  extractTextFromContent: vi.fn((content) => {
    if (typeof content === 'string') return content;
    return String(content);
  }),
}));

vi.mock('../../../src/agents/tools/tag-extractor.js', () => ({
  extractTagsFromQuery: mockExtractTags,
}));

describe('lookupCacheByTags', () => {
  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();
  });

  it('无标签时应返回空数组', async () => {
    mockExtractTags.mockResolvedValue([]);
    const result = await lookupCacheByTags('test query');
    expect(result).toEqual([]);
    expect(prismaMock.sharedMaterial.findMany).not.toHaveBeenCalled();
  });

  it('应按标签重叠度排序并限制 topK', async () => {
    mockExtractTags.mockResolvedValue(['react', 'hooks']);
    prismaMock.sharedMaterial.findMany.mockResolvedValue([
      { id: 'm1', query: 'q1', tags: ['react'], title: 't1', url: 'u1', snippet: 's1', sourceType: SourceType.UNKNOWN, domainScore: 50, isOfficial: false, lastRelevanceCheckAt: null, lastRelevanceResult: null },
      { id: 'm2', query: 'q2', tags: ['react', 'hooks'], title: 't2', url: 'u2', snippet: 's2', sourceType: SourceType.UNKNOWN, domainScore: 50, isOfficial: false, lastRelevanceCheckAt: null, lastRelevanceResult: null },
      { id: 'm3', query: 'q3', tags: ['vue'], title: 't3', url: 'u3', snippet: 's3', sourceType: SourceType.UNKNOWN, domainScore: 50, isOfficial: false, lastRelevanceCheckAt: null, lastRelevanceResult: null },
    ] as any);

    const result = await lookupCacheByTags('test', 2);
    expect(result).toHaveLength(2);
    expect(result[0].material.id).toBe('m2'); // 2 tag overlap
    expect(result[1].material.id).toBe('m1'); // 1 tag overlap
    expect(result[0].tagOverlap).toBe(2);
  });
});

describe('checkCacheRelevance', () => {
  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({ content: '{}' });
  });

  const mockMaterial = {
    id: 'm1',
    query: 'React hooks',
    tags: ['react'],
    title: 'React Hooks Guide',
    url: 'http://example.com',
    snippet: 'Learn React hooks',
    sourceType: SourceType.UNKNOWN,
    domainScore: 50,
    isOfficial: false,
    lastRelevanceCheckAt: new Date(Date.now() - 1000),
    lastRelevanceResult: true,
  };

  it('缓存未过期时应直接返回缓存结果', async () => {
    const result = await checkCacheRelevance(mockMaterial as any, 'React hooks');
    expect(result).toEqual({ relevant: true, reason: 'cached (within TTL)' });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('缓存过期时应调用 LLM 并更新数据库', async () => {
    const oldMaterial = {
      ...mockMaterial,
      lastRelevanceCheckAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), // 3 days ago
      lastRelevanceResult: null,
    };
    mockInvoke.mockResolvedValue({ content: JSON.stringify({ relevant: true, reason: 'matches query' }) });

    const result = await checkCacheRelevance(oldMaterial as any, 'React hooks');

    expect(result).toEqual({ relevant: true, reason: 'matches query' });
    expect(prismaMock.sharedMaterial.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'm1' },
        data: expect.objectContaining({ lastRelevanceResult: true }),
      })
    );
  });

  it('LLM 返回非 JSON 时应默认 relevant=true', async () => {
    const oldMaterial = {
      ...mockMaterial,
      lastRelevanceCheckAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      lastRelevanceResult: null,
    };
    mockInvoke.mockResolvedValue({ content: 'not json' });

    const result = await checkCacheRelevance(oldMaterial as any, 'query');
    expect(result.relevant).toBe(true);
  });

  it('LLM 抛出异常时应默认 relevant=true', async () => {
    const oldMaterial = {
      ...mockMaterial,
      lastRelevanceCheckAt: null,
      lastRelevanceResult: null,
    };
    mockInvoke.mockRejectedValue(new Error('GLM error'));

    const result = await checkCacheRelevance(oldMaterial as any, 'query');
    expect(result.relevant).toBe(true);
    expect(result.reason).toContain('LLM error');
  });
});

describe('getCacheHit', () => {
  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();
  });

  it('找到相关缓存时应返回 CacheHit', async () => {
    mockExtractTags.mockResolvedValue(['react']);
    prismaMock.sharedMaterial.findMany.mockResolvedValue([
      { id: 'm1', query: 'q1', tags: ['react'], title: 't1', url: 'u1', snippet: 's1', sourceType: SourceType.UNKNOWN, domainScore: 50, isOfficial: false, lastRelevanceCheckAt: new Date(), lastRelevanceResult: true },
    ] as any);

    const result = await getCacheHit('React hooks');
    expect(result).not.toBeNull();
    expect(result!.material.id).toBe('m1');
    expect(result!.relevance.relevant).toBe(true);
  });

  it('无相关缓存时应返回 null', async () => {
    mockExtractTags.mockResolvedValue(['react']);
    prismaMock.sharedMaterial.findMany.mockResolvedValue([]);

    const result = await getCacheHit('React hooks');
    expect(result).toBeNull();
  });
});

describe('saveToSharedCache', () => {
  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();
  });

  it('空结果时不应操作数据库', async () => {
    await saveToSharedCache('query', []);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('应批量 upsert 到数据库', async () => {
    prismaMock.sharedMaterial.findMany.mockResolvedValue([]);
    prismaMock.$transaction.mockResolvedValue([]);

    const results = [
      { title: 'React', url: 'http://react.dev', snippet: 'Official', sourceType: SourceType.OFFICIAL, domainScore: 90, isOfficial: true, tags: ['react'] },
      { title: 'Vue', url: 'http://vuejs.org', snippet: 'Guide', sourceType: SourceType.UNKNOWN, domainScore: 80, isOfficial: false, tags: ['vue'] },
    ];

    await saveToSharedCache('frontend frameworks', results);

    expect(prismaMock.$transaction).toHaveBeenCalled();
    expect(prismaMock.sharedMaterial.upsert).toHaveBeenCalledTimes(2);
  });

  it('已有记录时应合并标签', async () => {
    prismaMock.sharedMaterial.findMany.mockResolvedValue([
      { url: 'http://react.dev', tags: ['react', 'hooks'] },
    ] as any);
    prismaMock.$transaction.mockResolvedValue([]);

    const results = [
      { title: 'React', url: 'http://react.dev', snippet: 'Official', sourceType: SourceType.OFFICIAL, domainScore: 90, isOfficial: true, tags: ['react', 'components'] },
    ];

    await saveToSharedCache('react', results);

    const upsertCall = vi.mocked(prismaMock.sharedMaterial.upsert).mock.calls[0];
    const updateData = upsertCall[0].update as any;
    expect(updateData.tags).toEqual(expect.arrayContaining(['react', 'hooks', 'components']));
  });
});
