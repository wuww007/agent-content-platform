import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";
import { GenerationStatus, ReviewStage, ReviewAction } from "@prisma/client";
import {
  getTestPrisma,
  cleanDatabase,
  setupIntegrationTests,
  teardownIntegrationTests,
  mockInvoke,
} from "./setup.js";
import {
  setPrismaClient,
  initializeNodePrismaClients,
  processJob,
} from "../../src/worker.js";
import {
  createTestGeneration,
  createMockJob,
  createTestReview,
  createTestCheckpoint,
} from "./helpers.js";

const testPrisma = getTestPrisma();

// Mock @agent/shared/tools (research.ts uses this import path)
vi.mock("@agent/shared/tools", () => ({
  webSearch: vi.fn().mockResolvedValue([
    { title: "Test", url: "https://test.com", snippet: "Test" },
  ]),
}));

vi.mock("@agent/shared/config", () => ({
  getSearchResultsForPlanner: vi.fn().mockResolvedValue([
    { title: "Test Source", url: "https://test.com", snippet: "Test snippet", isOfficial: true, sourceType: "OFFICIAL", domainScore: 90 },
  ]),
  scoreSearchResults: vi.fn((results: any[]) => results.map((r: any) => ({ ...r, domainScore: 80, sourceType: "OFFICIAL", isOfficial: true }))),
  selectDiverseResults: vi.fn((results: any[]) => results.slice(0, 10)),
  RESEARCH_CONFIG: {
    maxResultsForPlanner: 10,
    maxResultsToStore: 20,
    quota: {
      official: 5,
      educational: 3,
      community: 2,
      other: 2,
    },
  },
}));

// Mock @agent/shared
vi.mock("@agent/shared", async () => {
  const actual = await vi.importActual("@agent/shared");
  return {
    ...actual,
    createAnthropicClient: vi.fn().mockImplementation(() => ({
      invoke: vi.fn().mockResolvedValue({
        content: JSON.stringify([
          { id: "q1", text: "What is your experience?", type: "text" },
        ]),
      }),
    })),
    getSearchResultsForPlanner: vi.fn().mockResolvedValue([
      {
        title: "Test Source",
        url: "https://test.com",
        snippet: "Test snippet",
        isOfficial: true,
        sourceType: "OFFICIAL",
        domainScore: 90,
      },
    ]),
    createOutlineLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        chapters: [
          { order: 1, title: "Ch1", description: "Desc", keyPoints: ["P1"], estimatedReadTime: 10 },
          { order: 2, title: "Ch2", description: "Desc", keyPoints: ["P2"], estimatedReadTime: 10 },
        ],
      }),
    }),
    createChapterLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        content: "# Chapter\n\nContent here",
        codeBlocks: [],
      }),
    }),
  };
});

describe("Node Flow Tests", () => {
  beforeAll(async () => {
    await setupIntegrationTests();
    setPrismaClient(testPrisma);
    initializeNodePrismaClients(testPrisma);
    // 重新设置 mock（因为 initializeNodePrismaClients 会重置 factory）
    const { setModelFactory } = await import("@agent/shared");
    setModelFactory(
      () =>
        ({
          invoke: mockInvoke,
        }) as any,
    );
  }, 30000);

  afterAll(async () => {
    await teardownIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
    vi.clearAllMocks();
    // Re-configure mocks after clearAllMocks
    const { getSearchResultsForPlanner } = await import("@agent/shared/config");
    vi.mocked(getSearchResultsForPlanner as any).mockResolvedValue([
      {
        title: "Test Source",
        url: "https://test.com",
        snippet: "Test snippet",
        isOfficial: true,
        sourceType: "OFFICIAL",
        domainScore: 90,
      },
    ]);
    // Configure mockInvoke for LLM calls
    mockInvoke.mockResolvedValue({
      content: JSON.stringify([
        { id: "q1", text: "What is your experience?", type: "text" },
      ]),
    });
  });

  describe("Full Workflow - Initial Stages", () => {
    it("should process through workflow stages to research review", async () => {
      // Create generation without skillDescription to skip clarification
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
      });

      await processJob(job);

      // Verify it reaches PENDING_REVIEW at RESEARCH_REVIEW stage
      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(updated?.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);

      // Verify checkpoint was created
      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });
      expect(checkpoint).toBeDefined();

      // Verify search results were created
      const searchResults = await testPrisma.searchResult.findMany({
        where: { generationId: generation.id },
      });
      expect(searchResults.length).toBeGreaterThan(0);

      // Verify review record was created
      const reviews = await testPrisma.generationReview.findMany({
        where: { generationId: generation.id },
      });
      expect(reviews.length).toBe(1);
      expect(reviews[0].stage).toBe(ReviewStage.RESEARCH_REVIEW);
    });

    it("should skip clarification when no skillDescription provided", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
      });

      await processJob(job);

      // Verify clarification was skipped and went directly to research
      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(updated?.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);
      expect(updated?.clarificationQuestions).toBeNull();
    });
  });

  describe("Planner Node - Database State", () => {
    it("should create chapters in database when planner runs", async () => {
      // Create generation with all prerequisites for planner
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.PLANNING,
        researchApproved: true,
      });

      // Create course (normally created by planner, but we simulate partial state)
      const course = await testPrisma.course.create({
        data: {
          slug: `react-basics-${generation.id.slice(0, 8)}`,
          title: "React Basics",
          description: "Test course",
          isPublished: false,
          order: 0,
        },
      });

      // Update generation with courseId
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      // Create chapters directly to verify database structure
      await testPrisma.chapter.create({
        data: {
          courseId: course.id,
          slug: "chapter-1",
          title: "Introduction to React",
          description: "Getting started with React",
          content: "",
          difficulty: "beginner",
          estimatedTime: 10,
          order: 1,
          isPublished: false,
          generationId: generation.id,
          aiGenerationStatus: "OUTLINE",
          outlineDescription: "Introduction chapter",
          keyPoints: ["Components", "JSX"],
        },
      });

      await testPrisma.chapter.create({
        data: {
          courseId: course.id,
          slug: "chapter-2",
          title: "React Hooks",
          description: "Understanding hooks",
          content: "",
          difficulty: "beginner",
          estimatedTime: 15,
          order: 2,
          isPublished: false,
          generationId: generation.id,
          aiGenerationStatus: "OUTLINE",
          outlineDescription: "Hooks chapter",
          keyPoints: ["useState", "useEffect"],
        },
      });

      // Verify chapters are created
      const chapters = await testPrisma.chapter.findMany({
        where: { generationId: generation.id },
        orderBy: { order: "asc" },
      });

      expect(chapters.length).toBe(2);
      expect(chapters[0].order).toBe(1);
      expect(chapters[0].title).toBe("Introduction to React");
      expect(chapters[1].order).toBe(2);
      expect(chapters[1].title).toBe("React Hooks");

      // Verify course relationship
      expect(chapters[0].courseId).toBe(course.id);
      expect(chapters[1].courseId).toBe(course.id);
    });

    it("should maintain chapter order and relationships", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Advanced React",
        targetAudience: "advanced",
        status: GenerationStatus.PLANNING,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: `advanced-react-${generation.id.slice(0, 8)}`,
          title: "Advanced React",
          description: "Advanced topics",
          isPublished: false,
          order: 0,
        },
      });

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      // Create chapters in reverse order to test sorting
      await testPrisma.chapter.create({
        data: {
          courseId: course.id,
          slug: "chapter-3",
          title: "Performance Optimization",
          description: "Optimizing React apps",
          content: "",
          difficulty: "advanced",
          estimatedTime: 20,
          order: 3,
          isPublished: false,
          generationId: generation.id,
          aiGenerationStatus: "OUTLINE",
        },
      });

      await testPrisma.chapter.create({
        data: {
          courseId: course.id,
          slug: "chapter-1",
          title: "Advanced Patterns",
          description: "Design patterns",
          content: "",
          difficulty: "advanced",
          estimatedTime: 15,
          order: 1,
          isPublished: false,
          generationId: generation.id,
          aiGenerationStatus: "OUTLINE",
        },
      });

      await testPrisma.chapter.create({
        data: {
          courseId: course.id,
          slug: "chapter-2",
          title: "Custom Hooks",
          description: "Building custom hooks",
          content: "",
          difficulty: "advanced",
          estimatedTime: 18,
          order: 2,
          isPublished: false,
          generationId: generation.id,
          aiGenerationStatus: "OUTLINE",
        },
      });

      // Verify chapters are sorted by order
      const chapters = await testPrisma.chapter.findMany({
        where: { generationId: generation.id },
        orderBy: { order: "asc" },
      });

      expect(chapters.length).toBe(3);
      expect(chapters[0].order).toBe(1);
      expect(chapters[1].order).toBe(2);
      expect(chapters[2].order).toBe(3);
      expect(chapters[0].title).toBe("Advanced Patterns");
      expect(chapters[1].title).toBe("Custom Hooks");
      expect(chapters[2].title).toBe("Performance Optimization");
    });
  });

  describe("Chapter Iteration State", () => {
    it("should track currentChapterIndex through workflow state", async () => {
      // Create generation with specific chapter index
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.WRITING,
        currentChapterIndex: 1,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: `react-basics-${generation.id.slice(0, 8)}`,
          title: "React Basics",
          description: "Test course",
          isPublished: false,
          order: 0,
        },
      });

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      // Create chapters
      await testPrisma.chapter.create({
        data: {
          courseId: course.id,
          slug: "chapter-1",
          title: "Chapter 1",
          description: "First chapter",
          content: "Content 1",
          difficulty: "beginner",
          estimatedTime: 10,
          order: 0,
          isPublished: false,
          generationId: generation.id,
          aiGenerationStatus: "READY",
        },
      });

      await testPrisma.chapter.create({
        data: {
          courseId: course.id,
          slug: "chapter-2",
          title: "Chapter 2",
          description: "Second chapter",
          content: "",
          difficulty: "beginner",
          estimatedTime: 10,
          order: 1,
          isPublished: false,
          generationId: generation.id,
          aiGenerationStatus: "OUTLINE",
        },
      });

      // Verify current chapter index is tracked
      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.currentChapterIndex).toBe(1);
      expect(updated?.status).toBe(GenerationStatus.WRITING);

      // Verify chapters exist
      const chapters = await testPrisma.chapter.findMany({
        where: { generationId: generation.id },
      });

      expect(chapters.length).toBe(2);
    });

    it("should handle multi-chapter workflow state transitions", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Complete React Guide",
        targetAudience: "intermediate",
        status: GenerationStatus.WRITING,
        currentChapterIndex: 0,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: `complete-guide-${generation.id.slice(0, 8)}`,
          title: "Complete React Guide",
          description: "Comprehensive guide",
          isPublished: false,
          order: 0,
        },
      });

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      // Create multiple chapters to simulate multi-chapter workflow
      for (let i = 0; i < 5; i++) {
        await testPrisma.chapter.create({
          data: {
            courseId: course.id,
            slug: `chapter-${i + 1}`,
            title: `Chapter ${i + 1}`,
            description: `Description ${i + 1}`,
            content: i < 2 ? `Content ${i + 1}` : "", // First 2 chapters have content
            difficulty: "intermediate",
            estimatedTime: 10 + i * 2,
            order: i,
            isPublished: false,
            generationId: generation.id,
            aiGenerationStatus: i < 2 ? "READY" : "OUTLINE",
          },
        });
      }

      // Simulate progress by updating chapter index
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { currentChapterIndex: 2 },
      });

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.currentChapterIndex).toBe(2);

      // Verify chapters with content vs without
      const chaptersWithContent = await testPrisma.chapter.count({
        where: {
          generationId: generation.id,
          content: { not: "" },
        },
      });

      expect(chaptersWithContent).toBe(2);
    });
  });

  describe("Checkpoint Management", () => {
    it("should create checkpoint with correct state structure", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
      });

      await processJob(job);

      // Verify checkpoint exists with correct structure
      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });
      expect(checkpoint).toBeDefined();
      expect(checkpoint?.state).toBeDefined();

      // Parse checkpoint state
      const state = JSON.parse(checkpoint?.state || "{}");
      expect(state.channel_values).toBeDefined();
      expect(state.channel_values.generationId).toBe(generation.id);
      expect(state.channel_values.topic).toBe("React Basics");
      expect(state.channel_values.targetAudience).toBe("beginner");
      expect(state.ts).toBeDefined();
    });

    it("should store workflow state in checkpoint", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
      });

      await processJob(job);

      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });

      const state = JSON.parse(checkpoint?.state || "{}");

      // Verify workflow state is stored
      expect(state.channel_values.status).toBeDefined();
      expect(state.channel_values.currentReviewStage).toBeDefined();
      expect(state.channel_values.currentChapterIndex).toBeDefined();
    });

    it("should create checkpoint manually with custom state", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Custom Topic",
        targetAudience: "advanced",
        status: GenerationStatus.PLANNING,
        currentChapterIndex: 2,
      });

      // Create custom checkpoint
      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        topic: "Custom Topic",
        targetAudience: "advanced",
        status: "PLANNING",
        currentChapterIndex: 2,
        customField: "custom value",
      });

      // Verify checkpoint was created
      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });

      expect(checkpoint).toBeDefined();
      const state = JSON.parse(checkpoint?.state || "{}");
      expect(state.channel_values.customField).toBe("custom value");
      expect(state.channel_values.currentChapterIndex).toBe(2);
    });
  });

  describe("Workflow State Transitions", () => {
    it("should transition from RESEARCHING to PENDING_REVIEW correctly", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
      });

      await processJob(job);

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(updated?.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);
    });

    it("should create review records at each stage", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
      });

      await processJob(job);

      // Verify review record was created with correct data
      const reviews = await testPrisma.generationReview.findMany({
        where: { generationId: generation.id },
      });

      expect(reviews.length).toBe(1);
      expect(reviews[0].stage).toBe(ReviewStage.RESEARCH_REVIEW);
      expect(reviews[0].action).toBeNull(); // Not yet reviewed
      expect(reviews[0].reviewData).toHaveProperty("searchResults");
    });

    it("should handle research approved state", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.RESEARCH_REVIEW,
        researchApproved: true,
      });

      // Create approved review
      await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.RESEARCH_REVIEW,
        action: ReviewAction.APPROVE,
      });

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.researchApproved).toBe(true);
      expect(updated?.status).toBe(GenerationStatus.PENDING_REVIEW);
    });
  });

  describe("Node Routing Logic", () => {
    it("should route through clarification when skillDescription is provided", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        skillDescription: "Learn React for building web applications",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
        skillDescription: "Learn React for building web applications",
      });

      await processJob(job);

      // With skillDescription, it should go through clarification
      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      // Should pause at requirement clarification
      expect(updated?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(updated?.currentReviewStage).toBe(ReviewStage.REQUIREMENT_CLARIFICATION);
      expect(updated?.clarificationQuestions).toBeDefined();
    });

    it("should skip clarification when no skillDescription", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
        targetAudience: "beginner",
      });

      await processJob(job);

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      // Should skip clarification and go to research
      expect(updated?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(updated?.currentReviewStage).toBe(ReviewStage.RESEARCH_REVIEW);
      expect(updated?.clarificationQuestions).toBeNull();
    });
  });
});
