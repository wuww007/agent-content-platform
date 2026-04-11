import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getTestPrisma, cleanDatabase } from '../setup.js';
import { createTutorialGraph, createInitialState } from '../../../src/agents/graph.js';
import { GenerationStatus, ReviewStage } from '@prisma/client';

const testPrisma = getTestPrisma();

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
    invoke: vi.fn().mockResolvedValue({
      content: 'Generated section content here.',
      codeBlocks: [],
    }),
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
                content: 'Hooks are a new addition to React...',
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
                content: 'The useState hook lets you add state to functional components...',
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
});
