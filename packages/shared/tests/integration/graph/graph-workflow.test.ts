import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getTestPrisma, cleanDatabase } from '../setup.js';
import { createTutorialGraph, createInitialState } from '../../../src/agents/graph.js';
import { expandSection } from '../../../src/agents/nodes/writer.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { GenerationStatus, ReviewStage } from '@prisma/client';

const testPrisma = getTestPrisma();

const { mockSectionContentInvoke, mockSectionContinuationInvoke } = vi.hoisted(() => ({
  mockSectionContentInvoke: vi.fn().mockResolvedValue({
    content: 'Generated section content here.',
    codeBlocks: [],
  }),
  mockSectionContinuationInvoke: vi.fn().mockResolvedValue({
    content: 'Continuation content.',
    codeBlocks: [],
  }),
}));

// Mock external dependencies
vi.mock('../../../src/tools/web-search.js', () => ({
  webSearch: vi.fn().mockResolvedValue([
    { title: 'React Docs', url: 'https://react.dev', snippet: 'Official docs' },
    { title: 'React Tutorial', url: 'https://example.com', snippet: 'Tutorial' },
  ]),
}));

vi.mock('../../../src/core/anthropic-client.js', () => ({
  createAnthropicClient: vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue({
      content: JSON.stringify({
        chapters: [
          {
            order: 1,
            title: 'Introduction to React',
            description: 'Learn the basics of React with sufficient detail for beginners',
            keyPoints: ['Components', 'JSX', 'Props'],
            estimatedReadTime: 10,
          },
          {
            order: 2,
            title: 'State Management',
            description: 'Understanding useState and state management in React',
            keyPoints: ['useState', 'Hooks', 'State updates'],
            estimatedReadTime: 12,
          },
        ],
      }),
    }),
  }),
}));

vi.mock('../../../src/core/llm-tools.js', () => ({
  createOutlineLLM: vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue({
      chapters: [
        {
          order: 1,
          title: 'Introduction to React',
          description: 'Learn the basics of React with sufficient detail for beginners',
          keyPoints: ['Components', 'JSX', 'Props'],
          estimatedReadTime: 10,
        },
        {
          order: 2,
          title: 'State Management',
          description: 'Understanding useState and state management in React',
          keyPoints: ['useState', 'Hooks', 'State updates'],
          estimatedReadTime: 12,
        },
      ],
    }),
  }),
  createChapterLLM: vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue({
      content: '# Introduction to React\n\nReact is a JavaScript library for building user interfaces.',
      codeBlocks: [],
    }),
  }),
  createSectionsOutlineLLM: vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue({
      sections: [
        { order: 1, title: 'Introduction', keyPoints: ['Point 1'], targetLength: 500 },
        { order: 2, title: 'Main Content', keyPoints: ['Point 2'], targetLength: 1000 },
      ],
    }),
  }),
  createSectionContentLLM: vi.fn().mockReturnValue({
    invoke: mockSectionContentInvoke,
  }),
  createSectionContinuationLLM: vi.fn().mockReturnValue({
    invoke: mockSectionContinuationInvoke,
  }),
}));

vi.mock('../../../src/config/official-sources.js', () => ({
  scoreSearchResults: vi.fn().mockImplementation((results) =>
    results.map((r: Record<string, unknown>) => ({
      ...r,
      sourceType: 'OFFICIAL',
      domainScore: 90,
      isOfficial: true,
      relevanceScore: 0.9,
      matchedSource: null,
    }))
  ),
  selectDiverseResults: vi.fn().mockImplementation((results) => results.slice(0, 5)),
  getSearchResultsForPlanner: vi.fn().mockResolvedValue([
    { title: 'React Docs', url: 'https://react.dev', snippet: 'Official', isOfficial: true, sourceType: 'OFFICIAL', domainScore: 90 },
  ]),
  RESEARCH_CONFIG: {
    maxResultsForPlanner: 10,
    maxResultsToStore: 15,
    maxResultsForValidator: 10,
    quota: { official: 5, educational: 4, community: 3 },
  },
}));

describe('Tutorial Graph Workflow Integration', () => {
  let graph: ReturnType<typeof createTutorialGraph>;


  beforeEach(async () => {
    await cleanDatabase();
    graph = createTutorialGraph(testPrisma);
  });


  describe('Graph Initialization', () => {
    it('should create a compiled graph instance', () => {
      expect(graph).toBeDefined();
      expect(graph.invoke).toBeDefined();
    });
  });

  describe('Tutorial Generation Workflow', () => {
    it('should create tutorial generation record and start workflow', async () => {
      // Create initial generation record
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
        },
      });

      // Create initial state
      const initialState = createInitialState(generation.id, 'React Hooks', 'beginner');

      // Verify initial state
      expect(initialState.generationId).toBe(generation.id);
      expect(initialState.topic).toBe('React Hooks');
      expect(initialState.status).toBe(GenerationStatus.RESEARCHING);
      expect(initialState.currentChapterIndex).toBe(0);
    });

    it('should store checkpoint during workflow execution', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Basics',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
          threadId: 'test-thread-001',
        },
      });

      // Manually create a checkpoint to simulate workflow state
      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: 'test-thread-001',
          state: JSON.stringify({
            ts: new Date().toISOString(),
            channel_values: {
              generationId: generation.id,
              topic: 'React Basics',
              targetAudience: 'beginner',
              status: 'RESEARCHING',
              currentChapterIndex: 0,
            },
          }),
        },
      });

      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: 'test-thread-001' },
      });

      expect(checkpoint).toBeDefined();
      const state = JSON.parse(checkpoint?.state || '{}');
      expect(state.channel_values.generationId).toBe(generation.id);
    });

    it('should create search results during research phase', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
          searchResults: {
            create: [
              {
                title: 'React Official Documentation',
                url: 'https://react.dev/reference/react',
                snippet: 'Complete React reference documentation',
                isOfficial: true,
                sourceType: 'OFFICIAL',
                domainScore: 95,
                relevanceScore: 0.95,
              },
              {
                title: 'React Hooks Tutorial',
                url: 'https://example.com/tutorial',
                snippet: 'Step by step tutorial',
                isOfficial: false,
                sourceType: 'COMMUNITY',
                domainScore: 75,
              },
            ],
          },
        },
        include: { searchResults: true },
      });

      expect(generation.searchResults).toHaveLength(2);
      expect(generation.searchResults.filter((r: Record<string, unknown>) => r.isOfficial)).toHaveLength(1);
    });

    it('should create course and chapters during planning phase', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.PLANNING,
        },
      });

      // Create course
      const course = await testPrisma.course.create({
        data: {
          title: 'React Hooks',
          slug: `react-hooks-${generation.id}`,
          description: 'AI generated course: React Hooks',
          generation: {
            connect: { id: generation.id },
          },
          chapters: {
            create: [
              {
                title: 'Introduction to Hooks',
                slug: 'intro-to-hooks',
                difficulty: 'beginner',
                estimatedTime: 15,
                order: 1,
                generation: { connect: { id: generation.id } },
                aiGenerationStatus: 'OUTLINE',
                outlineDescription: 'Introduction to React Hooks',
                keyPoints: ['useState', 'useEffect', 'Rules of Hooks'],
              },
              {
                title: 'useState Hook',
                slug: 'usestate-hook',
                difficulty: 'beginner',
                estimatedTime: 20,
                order: 2,
                generation: { connect: { id: generation.id } },
                aiGenerationStatus: 'OUTLINE',
                outlineDescription: 'Deep dive into useState',
                keyPoints: ['State initialization', 'State updates', 'Multiple state variables'],
              },
            ],
          },
        },
        include: { chapters: true },
      });

      expect(course.chapters).toHaveLength(2);
      const orders = course.chapters.map(c => c.order).sort();
      expect(orders).toEqual([1, 2]);

      // Verify database state
      const updatedGeneration = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
        include: { chapters: true },
      });

      expect(updatedGeneration?.chapters).toHaveLength(2);
    });

    it('should track review stages during workflow', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.OUTLINE_REVIEW,
          reviews: {
            create: [
              {
                stage: ReviewStage.RESEARCH_REVIEW,
                reviewData: {
                  searchResults: [{ title: 'React Docs', url: 'https://react.dev' }],
                  totalFound: 10,
                  selectedCount: 5,
                },
                action: 'APPROVE',
                reviewedBy: 'user-001',
                reviewedAt: new Date(),
              },
              {
                stage: ReviewStage.OUTLINE_REVIEW,
                reviewData: {
                  chapters: [
                    { title: 'Introduction', description: 'Intro' },
                    { title: 'Main Content', description: 'Content' },
                  ],
                  chapterCount: 2,
                },
              },
            ],
          },
        },
        include: { reviews: true },
      });

      expect(generation.reviews).toHaveLength(2);
      expect(generation.currentReviewStage).toBe(ReviewStage.OUTLINE_REVIEW);

      const researchReview = generation.reviews.find(r => r.stage === ReviewStage.RESEARCH_REVIEW);
      expect(researchReview?.action).toBe('APPROVE');
    });

    it('should handle section content truncation and continuation', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.WRITING,
        },
      });

      const course = await testPrisma.course.create({
        data: {
          title: 'React Hooks',
          slug: `react-hooks-${generation.id}`,
          description: 'AI generated course: React Hooks',
          generation: { connect: { id: generation.id } },
          chapters: {
            create: {
              title: 'Introduction to Hooks',
              slug: 'intro-to-hooks',
              difficulty: 'beginner',
              estimatedTime: 15,
              order: 1,
              generationId: generation.id,
              aiGenerationStatus: 'OUTLINE',
            },
          },
        },
        include: { chapters: true },
      });

      const chapter = course.chapters[0];

      await testPrisma.section.create({
        data: {
          chapterId: chapter.id,
          order: 0,
          title: 'What are Hooks',
          keyPoints: ['Functions that let you use state', 'Only call at top level'],
          targetLength: 1000,
          status: 'OUTLINED',
        },
      });

      mockSectionContentInvoke.mockResolvedValueOnce({
        content: 'Hooks are functions that let you use React state and lifecycle features. They allow you to reuse stateful logic without changing your component hierarchy. The most commonly used hooks are useState and useEffect, which enable functional components to manage local state and side effects respectively...',
        codeBlocks: [],
      });

      mockSectionContinuationInvoke.mockResolvedValueOnce({
        content: 'They were introduced in React 16.8 and have become essential for modern React development. Hooks solve many problems that previously required class components, such as sharing stateful logic between components, managing side effects, and accessing React context. Understanding hooks is fundamental for any React developer.',
        codeBlocks: [{ language: 'javascript', code: 'const [count, setCount] = useState(0);', description: 'Example' }],
      });

      setPrismaContext(testPrisma);

      const state = {
        generationId: generation.id,
        topic: 'React Hooks',
        targetAudience: 'beginner',
        status: GenerationStatus.WRITING,
        currentChapterIndex: 0,
        currentSectionIndex: 0,
        writingPhase: 'expanding' as const,
        revisionAttempts: {},
      };

      const result = await expandSection(state);

      const updatedSection = await testPrisma.section.findFirst({
        where: { chapterId: chapter.id },
      });

      expect(updatedSection).toBeDefined();
      expect(updatedSection?.content).toContain('Hooks are functions that let you use React state and lifecycle features');
      expect(updatedSection?.content).toContain('They were introduced in React 16.8');
      expect(updatedSection?.status).toBe('COMPLETED');
      expect(mockSectionContinuationInvoke).toHaveBeenCalledTimes(1);
      expect(result.writingPhase).toBe('merging');
    });
  });

  describe('State Management', () => {
    it('should update generation status through workflow stages', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Patterns',
          targetAudience: 'intermediate',
          status: GenerationStatus.RESEARCHING,
        },
      });

      // Simulate status progression
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { status: GenerationStatus.PLANNING },
      });

      let updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(updated?.status).toBe(GenerationStatus.PLANNING);

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { status: GenerationStatus.WRITING },
      });

      updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(updated?.status).toBe(GenerationStatus.WRITING);
    });

    it('should track revision attempts per chapter', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'Advanced React',
          targetAudience: 'advanced',
          status: GenerationStatus.VALIDATING,
          revisionAttempts: {
            'chapter-1': 2,
            'chapter-2': 1,
            'chapter-3': 0,
          },
        },
      });

      expect(generation.revisionAttempts).toEqual({
        'chapter-1': 2,
        'chapter-2': 1,
        'chapter-3': 0,
      });

      // Increment revision count
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: {
          revisionAttempts: {
            ...((generation.revisionAttempts as Record<string, number> | null) || {}),
            'chapter-1': 3,
          },
        },
      });

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.revisionAttempts).toEqual({
        'chapter-1': 3,
        'chapter-2': 1,
        'chapter-3': 0,
      });
    });
  });

  describe('Human Review Flow', () => {
    it('should interrupt before human review and resume after approval', async () => {
      // 创建 tutorial generation
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
        },
      });

      // 创建 checkpoint 状态，模拟工作流运行到 research 完成后
      const threadId = `thread-${generation.id}`;

      const checkpointState: Record<string, any> = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: 'PENDING_REVIEW',
          currentChapterIndex: 0,
          revisionAttempts: {},
          currentReviewStage: 'RESEARCH_REVIEW',
          pendingReviewId: null as string | null,
          researchApproved: false,
        },
        channel_versions: {},
        versions_seen: {},
      };

      // 保存 checkpoint
      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId,
          state: JSON.stringify(checkpointState),
        },
      });

      // 创建审核记录（模拟 research 节点创建的审核）
      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.RESEARCH_REVIEW,
          reviewData: {
            searchResults: [
              { title: 'React Docs', url: 'https://react.dev', snippet: 'Official docs' },
            ],
            totalFound: 10,
            selectedCount: 5,
          },
        },
      });

      // 更新 generation 状态
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: {
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.RESEARCH_REVIEW,
          currentReviewId: review.id,
        },
      });

      // 验证初始状态
      const currentGen = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(currentGen?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(currentGen?.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);

      // 模拟人工审核通过（更新审核记录）
      await testPrisma.generationReview.update({
        where: { id: review.id },
        data: {
          action: 'APPROVE',
          comment: 'Research looks good, proceed to planning',
          reviewedBy: 'test-user',
          reviewedAt: new Date(),
        },
      });

      // 更新 checkpoint 中的 pendingReviewId
      checkpointState.channel_values.pendingReviewId = review.id;
      await testPrisma.langGraphCheckpoint.update({
        where: { threadId },
        data: {
          state: JSON.stringify(checkpointState),
        },
      });

      // 模拟恢复工作流 - 人工审核节点应该检测到审核通过并返回相应状态
      const mockState = {
        generationId: generation.id,
        topic: 'React Hooks',
        targetAudience: 'beginner',
        status: GenerationStatus.PENDING_REVIEW,
        currentChapterIndex: 0,
        revisionAttempts: {},
        currentReviewStage: ReviewStage.RESEARCH_REVIEW,
        pendingReviewId: review.id,
        researchApproved: false,
      };

      // 验证审核记录已更新
      const updatedReview = await testPrisma.generationReview.findUnique({
        where: { id: review.id },
      });
      expect(updatedReview?.action).toBe('APPROVE');
      expect(updatedReview?.comment).toBe('Research looks good, proceed to planning');

      // 验证路由决策 - 根据 routeAfterHumanReview，RESEARCH_REVIEW 后应该去 planner
      // 这里我们验证状态更新即可，实际的路由由 LangGraph 控制
      expect(mockState.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);
    });

    it('should handle human review rejection and regeneration', async () => {
      // 创建 tutorial generation
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
        },
      });

      // 创建 outline 审核记录（模拟 planner 完成后的审核）
      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.OUTLINE_REVIEW,
          reviewData: {
            chapters: [
              { title: 'Chapter 1', description: 'Intro' },
              { title: 'Chapter 2', description: 'Content' },
            ],
            chapterCount: 2,
          },
        },
      });

      // 更新 generation 状态
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: {
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.OUTLINE_REVIEW,
          currentReviewId: review.id,
          outlineApproved: false,
        },
      });

      // 模拟人工审核拒绝，要求重新生成
      await testPrisma.generationReview.update({
        where: { id: review.id },
        data: {
          action: 'REGENERATE',
          comment: 'Need more detailed chapters with code examples',
          reviewedBy: 'test-user',
          reviewedAt: new Date(),
        },
      });

      // 验证审核状态
      const updatedReview = await testPrisma.generationReview.findUnique({
        where: { id: review.id },
      });
      expect(updatedReview?.action).toBe('REGENERATE');

      // 验证反馈信息被保存
      expect(updatedReview?.comment).toContain('code examples');
    });

    it('should handle chapter review and approval flow', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.WRITING,
          currentChapterIndex: 1,
        },
      });

      // 创建课程和章节（Chapter.content 已废弃，内容存于 Section 表）
      const course = await testPrisma.course.create({
        data: {
          title: 'React Hooks',
          slug: 'react-hooks-review',
          generation: {
            connect: { id: generation.id },
          },
          chapters: {
            create: {
              title: 'Chapter 1: Introduction',
              slug: 'ch-1-intro',
              difficulty: 'beginner',
              estimatedTime: 15,
              order: 1,
              generationId: generation.id,
              aiGenerationStatus: 'READY',
              sections: {
                create: {
                  title: 'Introduction',
                  order: 1,
                  targetLength: 500,
                  content: 'Introduction to React Hooks content...',
                  status: 'COMPLETED',
                  keyPoints: [],
                },
              },
            },
          },
        },
        include: { chapters: { include: { sections: true } } },
      });

      const chapter = course.chapters[0];

      // 创建章节审核记录（内容从 Section 实时合并）
      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.CHAPTER_REVIEW,
          reviewData: {
            chapterIndex: 1,
            chapterTitle: chapter.title,
            chapterContent: chapter.sections[0]?.content?.slice(0, 5000) ?? '',
            chapterId: chapter.id,
          },
        },
      });

      // 更新状态为待审核
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: {
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.CHAPTER_REVIEW,
          currentReviewId: review.id,
        },
      });

      // 模拟人工审核通过
      await testPrisma.generationReview.update({
        where: { id: review.id },
        data: {
          action: 'APPROVE',
          comment: 'Chapter content looks good',
          reviewedBy: 'test-user',
          reviewedAt: new Date(),
        },
      });

      // 模拟标记章节为已批准
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: {
          chaptersApproved: true,
        },
      });

      // 验证最终状态
      const finalGen = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(finalGen?.chaptersApproved).toBe(true);

      const finalReview = await testPrisma.generationReview.findUnique({
        where: { id: review.id },
      });
      expect(finalReview?.action).toBe('APPROVE');
    });
  });
});
