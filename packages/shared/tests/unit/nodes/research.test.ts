import { describe, it, expect, vi, beforeEach } from 'vitest';
import { researchNode } from '../../../src/agents/nodes/research.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import { TutorialGenState } from '../../../src/agents/state.js';

// Mock web-search
vi.mock('@agent/shared/tools', () => ({
  webSearch: vi.fn().mockResolvedValue([
    { title: 'Test Result', url: 'http://test.com', snippet: 'Test snippet' },
  ]),
}));

// Mock model-factory to inject a mock LLM without hitting the network
vi.mock('../../../src/core/model-factory.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/core/model-factory.js')>();
  return {
    ...actual,
    getModel: vi.fn().mockResolvedValue({
      invoke: vi.fn().mockResolvedValue({
        content: JSON.stringify([
          'React tutorial guide',
          'React best practices',
          'React examples',
        ]),
      }),
    }),
  };
});

// Mock official-sources
vi.mock('@agent/shared/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@agent/shared/config')>();
  return {
    ...actual,
    scoreSearchResults: vi.fn().mockImplementation((results) =>
      results.map((r: { title: string; url: string; snippet: string }) => ({
        ...r,
        sourceType: 'GENERAL',
        domainScore: 50,
        isOfficial: false,
        relevanceScore: 0.8,
        matchedSource: null,
      }))
    ),
    selectDiverseResults: vi.fn().mockImplementation((results) => results.slice(0, 5)),
  };
});

describe('researchNode', () => {
  const mockGenerationId = 'gen-123';
  const mockReviewId = 'review-456';

  const baseState: TutorialGenState = {
    generationId: mockGenerationId,
    topic: 'React Hooks',
    targetAudience: 'beginner',
    currentChapterIndex: 0,
    status: GenerationStatus.RESEARCHING,
    revisionAttempts: {},
  };

  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
  });

  describe('幂等性检查', () => {
    it('当 researchApproved=true 时应跳过并返回 PLANNING 状态', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: true,
      } as any);

      const state = { ...baseState, researchApproved: true };
      const result = await researchNode(state);

      expect(result.status).toBe(GenerationStatus.PLANNING);
      expect(prismaMock.searchResult.count).not.toHaveBeenCalled();
    });

    it('已有搜索结果且非重新生成时应跳过', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: false,
      } as any);
      prismaMock.searchResult.count.mockResolvedValue(5);

      const result = await researchNode(baseState);

      expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(result.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);
    });

    it('有审核反馈时应该重新搜索', async () => {
      const { webSearch } = await import('@agent/shared/tools');
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: false,
      } as any);
      prismaMock.searchResult.count.mockResolvedValue(5);
      prismaMock.generationReview.create.mockResolvedValue({
        id: mockReviewId,
      } as any);
      prismaMock.tutorialGeneration.update.mockResolvedValue({} as any);
      prismaMock.searchResult.deleteMany.mockResolvedValue({ count: 0 } as any);
      prismaMock.searchResult.create.mockResolvedValue({} as any);

      const state = {
        ...baseState,
        reviewFeedback: 'Need more official sources',
      };

      await researchNode(state);

      expect(webSearch).toHaveBeenCalled();
    });
  });

  describe('搜索查询生成', () => {
    beforeEach(() => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: false,
      } as any);
      prismaMock.searchResult.count.mockResolvedValue(0);
      prismaMock.generationReview.create.mockResolvedValue({
        id: mockReviewId,
      } as any);
      prismaMock.tutorialGeneration.update.mockResolvedValue({} as any);
      prismaMock.searchResult.deleteMany.mockResolvedValue({ count: 0 } as any);
      prismaMock.searchResult.create.mockResolvedValue({} as any);
    });

    it('应该正确解析 LLM 返回的 JSON 查询列表', async () => {
      const { webSearch } = await import('@agent/shared/tools');

      await researchNode(baseState);

      expect(webSearch).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ query: 'React tutorial guide', category: 'general' }),
          expect.objectContaining({ query: 'React best practices', category: 'general' }),
          expect.objectContaining({ query: 'React examples', category: 'general' }),
        ])
      );
    });

    it('解析失败时应使用 fallback 查询', async () => {
      const { setModelFactory, resetModelFactory } = await import('../../../src/core/model-factory.js');

      // Inject a mock model that returns invalid JSON
      setModelFactory(() =>
        ({
          invoke: vi.fn().mockResolvedValue({
            content: 'invalid json response',
          }),
        } as any)
      );

      const { webSearch } = await import('@agent/shared/tools');
      // Reset call count
      vi.mocked(webSearch).mockClear();

      await researchNode(baseState);

      // Restore factory for other tests
      resetModelFactory();

      // After parse failure, fallback queries should be used (fallback uses topic as prefix)
      expect(webSearch).toHaveBeenCalled();
      const calls = vi.mocked(webSearch).mock.calls;
      const queries = calls[0][0];
      expect(queries.some((q: { query: string; category?: string }) => q.query.includes('React'))).toBe(true);
    });
  });

  describe('数据库操作', () => {
    beforeEach(() => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: false,
      } as any);
      prismaMock.searchResult.count.mockResolvedValue(0);
      prismaMock.generationReview.create.mockResolvedValue({
        id: mockReviewId,
      } as any);
      prismaMock.tutorialGeneration.update.mockResolvedValue({} as any);
      prismaMock.searchResult.deleteMany.mockResolvedValue({ count: 0 } as any);
      prismaMock.searchResult.create.mockResolvedValue({} as any);
    });

    it('应该使用事务先删除旧结果再插入新结果', async () => {
      await researchNode(baseState);

      expect(prismaMock.$transaction).toHaveBeenCalled();
    });

    it('应该创建审核记录并更新任务状态', async () => {
      const result = await researchNode(baseState);

      expect(prismaMock.generationReview.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          generationId: mockGenerationId,
          stage: ReviewStage.RESEARCH_REVIEW,
          reviewData: expect.objectContaining({
            searchResults: expect.any(Array),
            totalFound: expect.any(Number),
            selectedCount: expect.any(Number),
            officialCount: expect.any(Number),
          }),
        }),
      });

      expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(result.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);
      expect(result.pendingReviewId).toBe(mockReviewId);
    });
  });

  describe('反馈调整查询', () => {
    it('提到官方来源时应添加官方查询', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: false,
      } as any);
      prismaMock.searchResult.count.mockResolvedValue(5);
      prismaMock.generationReview.create.mockResolvedValue({
        id: mockReviewId,
      } as any);
      prismaMock.tutorialGeneration.update.mockResolvedValue({} as any);
      prismaMock.searchResult.deleteMany.mockResolvedValue({ count: 0 } as any);
      prismaMock.searchResult.create.mockResolvedValue({} as any);

      const { webSearch } = await import('@agent/shared/tools');
      vi.mocked(webSearch).mockClear();

      const state = {
        ...baseState,
        reviewFeedback: 'Need more official documentation',
      };

      await researchNode(state);

      const calls = vi.mocked(webSearch).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const queries = calls[0][0];
      expect(queries.some((q: { query: string; category?: string }) => q.category === 'official')).toBe(true);
    });

    it('提到示例时应添加示例相关查询', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: false,
      } as any);
      prismaMock.searchResult.count.mockResolvedValue(5);
      prismaMock.generationReview.create.mockResolvedValue({
        id: mockReviewId,
      } as any);
      prismaMock.tutorialGeneration.update.mockResolvedValue({} as any);
      prismaMock.searchResult.deleteMany.mockResolvedValue({ count: 0 } as any);
      prismaMock.searchResult.create.mockResolvedValue({} as any);

      const { webSearch } = await import('@agent/shared/tools');
      vi.mocked(webSearch).mockClear();

      const state = {
        ...baseState,
        reviewFeedback: 'Need more examples',
      };

      await researchNode(state);

      const calls = vi.mocked(webSearch).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const queries = calls[0][0];
      expect(queries.some((q: { query: string; category?: string }) => q.query.includes('examples'))).toBe(true);
    });

    it('提到深度内容时应添加深度相关查询', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        researchApproved: false,
      } as any);
      prismaMock.searchResult.count.mockResolvedValue(5);
      prismaMock.generationReview.create.mockResolvedValue({
        id: mockReviewId,
      } as any);
      prismaMock.tutorialGeneration.update.mockResolvedValue({} as any);
      prismaMock.searchResult.deleteMany.mockResolvedValue({ count: 0 } as any);
      prismaMock.searchResult.create.mockResolvedValue({} as any);

      const { webSearch } = await import('@agent/shared/tools');
      vi.mocked(webSearch).mockClear();

      const state = {
        ...baseState,
        reviewFeedback: 'Need more depth',
      };

      await researchNode(state);

      const calls = vi.mocked(webSearch).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const queries = calls[0][0];
      expect(queries.some((q: { query: string; category?: string }) => q.query.includes('advanced') || q.query.includes('comprehensive'))).toBe(true);
    });
  });
});
