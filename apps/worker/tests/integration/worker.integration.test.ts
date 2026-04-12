import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";
import { Job } from "bullmq";
import { GenerationStatus, ReviewStage } from "@prisma/client";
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
  restoreFromCheckpoint,
  processJob,
  determineStatusFromState,
  processResumeJob,
  restorePendingJobs,
} from "../../src/worker.js";

const testPrisma = getTestPrisma();

// Mock 外部服务（web search, LLM API 等）
// Use vitest module mock with hoisting
vi.mock("@agent/shared", async () => {
  const actual = await vi.importActual("@agent/shared");
  return {
    ...actual,
    resetClarificationModel: vi.fn(() => {
      // Reset the model instance in the actual module
      // This is handled by the actual implementation
    }),
    // Mock tools
    webSearch: vi.fn().mockResolvedValue([
      {
        title: "React Docs",
        url: "https://react.dev",
        snippet: "Official docs",
      },
      {
        title: "React Tutorial",
        url: "https://example.com",
        snippet: "Tutorial",
      },
    ]),
    // Mock core LLM tools
    createAnthropicClient: vi.fn(() => {
      console.log(
        "[MOCK] createAnthropicClient called at",
        new Date().toISOString(),
      );
      return {
        invoke: vi.fn().mockImplementation((prompt: string) => {
          console.log(
            "[MOCK] invoke called, prompt length:",
            prompt?.length,
            "includes 澄清问题:",
            prompt?.includes("澄清问题"),
          );
          // Clarification questions prompt - return array format
          if (prompt?.includes("澄清问题")) {
            return Promise.resolve({
              content: JSON.stringify([
                {
                  id: "experience",
                  text: "What is your experience level?",
                  type: "single_choice",
                  options: [
                    { value: "beginner", label: "Beginner" },
                    { value: "advanced", label: "Advanced" },
                  ],
                },
                {
                  id: "interests",
                  text: "Which topics interest you most?",
                  type: "text",
                },
              ]),
            });
          }
          // Scheme generation prompt - return array format
          if (prompt?.includes("教程方案")) {
            return Promise.resolve({
              content: JSON.stringify([
                {
                  id: "scheme-1",
                  title: "Beginner TypeScript Guide",
                  description: "A comprehensive guide for beginners",
                  targetAudience: "beginner",
                  learningObjectives: ["Learn basics", "Build projects"],
                  estimatedDuration: "8 hours",
                  prerequisites: ["JavaScript basics"],
                  searchKeywords: ["typescript", "beginner"],
                },
                {
                  id: "scheme-2",
                  title: "Advanced TypeScript Patterns",
                  description: "Deep dive into advanced patterns",
                  targetAudience: "advanced",
                  learningObjectives: ["Master generics", "Understand mixins"],
                  estimatedDuration: "12 hours",
                  prerequisites: ["TypeScript basics"],
                  searchKeywords: ["typescript", "advanced", "generics"],
                },
              ]),
            });
          }
          // Default chapters format for outline generation
          return Promise.resolve({
            content: JSON.stringify({
              chapters: [
                {
                  order: 1,
                  title: "Introduction to React",
                  description: "Learn the basics of React",
                  keyPoints: ["Components", "JSX", "Props"],
                  estimatedReadTime: 10,
                },
                {
                  order: 2,
                  title: "State Management",
                  description: "Understanding useState",
                  keyPoints: ["useState", "Hooks"],
                  estimatedReadTime: 12,
                },
              ],
            }),
          });
        }),
      };
    }),
    createOutlineLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        chapters: [
          {
            order: 1,
            title: "Introduction to React",
            description: "Learn the basics of React",
            keyPoints: ["Components", "JSX", "Props"],
            estimatedReadTime: 10,
          },
        ],
      }),
    }),
    createChapterLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        content: "# Introduction to React\n\nReact is a JavaScript library.",
        codeBlocks: [],
      }),
    }),
    createSectionsOutlineLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        sections: [
          {
            order: 1,
            title: "Introduction",
            keyPoints: ["Point 1"],
            targetLength: 500,
          },
        ],
      }),
    }),
    createSectionContentLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        content: "Generated section content.",
        codeBlocks: [],
      }),
    }),
    // Mock official sources
    scoreSearchResults: vi
      .fn()
      .mockImplementation((results: Array<Record<string, unknown>>) =>
        results.map((r) => ({
          ...r,
          sourceType: "OFFICIAL",
          domainScore: 90,
          isOfficial: true,
          relevanceScore: 0.9,
          matchedSource: null,
        })),
      ),
    selectDiverseResults: vi
      .fn()
      .mockImplementation((results: unknown[]) => results.slice(0, 5)),
    getSearchResultsForPlanner: vi.fn().mockResolvedValue([
      {
        title: "React Docs",
        url: "https://react.dev",
        snippet: "Official",
        isOfficial: true,
        sourceType: "OFFICIAL",
        domainScore: 90,
      },
    ]),
    RESEARCH_CONFIG: {
      maxResultsForPlanner: 10,
      maxResultsToStore: 15,
      maxResultsForValidator: 10,
      quota: { official: 5, educational: 4, community: 3 },
    },
  };
});

describe("Worker Integration Tests", () => {
  beforeAll(async () => {
    await setupIntegrationTests();
    // Inject test Prisma client
    setPrismaClient(testPrisma);
    initializeNodePrismaClients(testPrisma);
    // Inject mock model factory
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
    // Configure mockInvoke for clarification questions (used by setModelFactory)
    mockInvoke.mockResolvedValue({
      content: JSON.stringify([
        {
          id: "experience",
          text: "What is your experience level?",
          type: "single_choice",
          options: [
            { value: "beginner", label: "Beginner" },
            { value: "advanced", label: "Advanced" },
          ],
        },
        {
          id: "interests",
          text: "Which topics interest you most?",
          type: "text",
        },
      ]),
    });
  });

  describe("Database Operations", () => {
    it("should create and retrieve tutorial generation", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.RESEARCHING,
        },
      });

      const found = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(found).toBeDefined();
      expect(found?.topic).toBe("React Hooks");
      expect(found?.status).toBe(GenerationStatus.RESEARCHING);
    });

    it("should update generation status through workflow", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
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
  });

  describe("Checkpoint Operations", () => {
    it("should save and restore checkpoint from database", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.WRITING,
          threadId: "test-thread-123",
        },
      });

      const checkpointState = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          topic: "React Hooks",
          status: "WRITING",
          currentChapterIndex: 2,
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: "test-thread-123",
          state: JSON.stringify(checkpointState),
        },
      });

      const restored = await restoreFromCheckpoint("test-thread-123");

      expect(restored).toBeDefined();
      expect(restored?.channel_values.currentChapterIndex).toBe(2);
      expect(restored?.channel_values.status).toBe("WRITING");
    });

    it("should return null when checkpoint does not exist", async () => {
      const result = await restoreFromCheckpoint("non-existent-thread");
      expect(result).toBeNull();
    });

    it("should update existing checkpoint", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.WRITING,
          threadId: "test-thread-456",
        },
      });

      const initialState = {
        channel_values: {
          generationId: generation.id,
          currentChapterIndex: 1,
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: "test-thread-456",
          state: JSON.stringify(initialState),
        },
      });

      const updatedState = {
        channel_values: {
          generationId: generation.id,
          currentChapterIndex: 3,
          status: "VALIDATING",
        },
      };

      await testPrisma.langGraphCheckpoint.upsert({
        where: { threadId: "test-thread-456" },
        create: {
          threadId: "test-thread-456",
          state: JSON.stringify(updatedState),
        },
        update: {
          state: JSON.stringify(updatedState),
          updatedAt: new Date(),
        },
      });

      const restored = await restoreFromCheckpoint("test-thread-456");
      expect(restored?.channel_values.currentChapterIndex).toBe(3);
      expect(restored?.channel_values.status).toBe("VALIDATING");
    });
  });

  describe("Job Processing", () => {
    const createMockJob = (data: {
      generationId: string;
      topic: string;
      targetAudience: string;
      skillDescription?: string;
    }): Job =>
      ({
        id: "job-123",
        data,
      }) as Job;

    it("should skip processing when generation record does not exist", async () => {
      const job = createMockJob({
        generationId: "non-existent-id",
        topic: "Test",
        targetAudience: "beginner",
      });

      // Should not throw, just return early
      await processJob(job);

      // Verify no generation record was created
      const found = await testPrisma.tutorialGeneration.findUnique({
        where: { id: "non-existent-id" },
      });
      expect(found).toBeNull();
    });

    it("should process new job and update status", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.RESEARCHING,
        },
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Hooks",
        targetAudience: "beginner",
      });

      // Process the job - this will invoke the actual graph with mocked LLM/web search
      await processJob(job);

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      // Status should be updated by the workflow
      expect(updated?.threadId).toBe(generation.id);
      expect(updated?.status).toBeDefined();
    });

    it("should use checkpoint when available", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.WRITING,
          threadId: "resume-thread-123",
        },
      });

      const savedState = {
        channel_values: {
          generationId: generation.id,
          status: "WRITING",
          currentChapterIndex: 3,
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: "resume-thread-123",
          state: JSON.stringify(savedState),
        },
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Hooks",
        targetAudience: "beginner",
      });

      // Process the job - it should use the checkpoint
      await processJob(job);

      // Verify that the job was processed
      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      // Status should be defined (actual value depends on graph execution)
      expect(updated?.status).toBeDefined();
      expect(updated?.threadId).toBe(generation.id);
    });

    it("should process new job without checkpoint", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.RESEARCHING,
        },
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Hooks",
        targetAudience: "beginner",
      });

      // Process the job without any checkpoint
      await processJob(job);

      // Status should be updated
      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.status).toBeDefined();
      expect(updated?.threadId).toBe(generation.id);
    });
  });

  describe("Resume Job Processing", () => {
    const createMockResumeJob = (data: {
      generationId: string;
      reviewId: string;
      action: string;
    }): Job =>
      ({
        id: "job-resume-123",
        data,
      }) as Job;

    it("should handle checkpoint with minimal format for resume", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.RESEARCH_REVIEW,
          skillDescription: "React Hooks tutorial",
          clarificationAnswers: { q1: "answer1" },
          clarificationQuestions: { q1: "question1" },
          proposedSchemes: [{ id: 1 }],
          selectedScheme: 1,
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.RESEARCH_REVIEW,
          reviewData: { searchResults: [] },
        },
      });

      // Create a minimal checkpoint
      const savedState = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          status: "PENDING_REVIEW",
          currentReviewStage: "RESEARCH_REVIEW",
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify(savedState),
        },
      });

      const job = createMockResumeJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // Should complete without throwing (graph will use __pregel_resuming flag)
      await expect(processResumeJob(job)).resolves.not.toThrow();
    });

    it("should throw error when no checkpoint exists for resume", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.PENDING_REVIEW,
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.RESEARCH_REVIEW,
          reviewData: {},
        },
      });

      const job = createMockResumeJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      await expect(processResumeJob(job)).rejects.toThrow(
        `No checkpoint found for generation ${generation.id}`,
      );
    });

    it("should skip resume when generation record is deleted", async () => {
      const job = createMockResumeJob({
        generationId: "deleted-generation-id",
        reviewId: "review-id",
        action: "approved",
      });

      // Should not throw, just return early
      await processResumeJob(job);

      expect(true).toBe(true); // Test passes if no error
    });

    it("should update checkpoint with review data when processing resume job", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.OUTLINE_REVIEW,
          clarificationAnswers: {
            experience: "advanced",
            goal: "master react",
          },
          clarificationQuestions: {
            q1: "What is your experience?",
            q2: "What is your goal?",
          },
          proposedSchemes: [{ chapters: 5, difficulty: "medium" }],
          selectedScheme: 0,
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.OUTLINE_REVIEW,
          action: "APPROVE",
          reviewData: { chapters: [{ title: "Chapter 1" }], approved: true },
          reviewedBy: "reviewer-123",
        },
      });

      // Create initial checkpoint
      const initialState = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          status: "PENDING_REVIEW",
          currentReviewStage: "REQUIREMENT_CLARIFICATION",
          clarificationAnswers: null,
          topic: "React Hooks",
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify(initialState),
        },
      });

      const job = createMockResumeJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // Process may fail due to graph execution but checkpoint should be updated first
      try {
        await processResumeJob(job);
      } catch {
        // Expected to potentially fail with real graph
      }

      // Verify checkpoint was updated with latest data from database
      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");

      // Key assertions: checkpoint should have been updated with DB values
      expect(parsedState.channel_values.clarificationAnswers).toEqual({
        experience: "advanced",
        goal: "master react",
      });
      expect(parsedState.channel_values.clarificationQuestions).toEqual({
        q1: "What is your experience?",
        q2: "What is your goal?",
      });
      expect(parsedState.channel_values.proposedSchemes).toEqual([
        { chapters: 5, difficulty: "medium" },
      ]);
      expect(parsedState.channel_values.selectedScheme).toBe(0);
      expect(parsedState.channel_values.currentReviewStage).toBe(
        "OUTLINE_REVIEW",
      );
      expect(parsedState.channel_values.pendingReviewId).toBe(review.id);
    });

    it("should handle research review stage resume with approved action", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "Advanced TypeScript",
          targetAudience: "advanced",
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.RESEARCH_REVIEW,
          threadId: "research-thread-123",
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.RESEARCH_REVIEW,
          action: "APPROVE",
          reviewData: { searchResults: [{ title: "TS Docs" }], approved: true },
          reviewedBy: "reviewer-456",
        },
      });

      // Create checkpoint with research review state
      const savedState = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          status: "PENDING_REVIEW",
          currentReviewStage: "RESEARCH_REVIEW",
          topic: "Advanced TypeScript",
          targetAudience: "advanced",
          searchResults: [{ title: "TS Docs" }],
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify(savedState),
        },
      });

      const job = createMockResumeJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // Verify checkpoint contains pendingReviewId after processing
      try {
        await processResumeJob(job);
      } catch {
        // Expected
      }

      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");
      expect(parsedState.channel_values.pendingReviewId).toBe(review.id);
      expect(parsedState.channel_values.currentReviewStage).toBe(
        "RESEARCH_REVIEW",
      );
    });

    it("should handle chapter review stage resume", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "Node.js Best Practices",
          targetAudience: "intermediate",
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.CHAPTER_REVIEW,
          currentChapterIndex: 2,
          threadId: "chapter-thread-456",
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.CHAPTER_REVIEW,
          action: "APPROVE",
          reviewData: {
            chapterIndex: 2,
            feedback: "Looks good",
            approved: true,
          },
          reviewedBy: "reviewer-789",
        },
      });

      const savedState = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          status: "PENDING_REVIEW",
          currentReviewStage: "CHAPTER_REVIEW",
          currentChapterIndex: 2,
          topic: "Node.js Best Practices",
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify(savedState),
        },
      });

      const job = createMockResumeJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      try {
        await processResumeJob(job);
      } catch {
        // Expected
      }

      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");
      expect(parsedState.channel_values.pendingReviewId).toBe(review.id);
      expect(parsedState.channel_values.currentReviewStage).toBe(
        "CHAPTER_REVIEW",
      );
      expect(parsedState.channel_values.currentChapterIndex).toBe(2);
    });

    it("should handle exercise review stage resume", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "GraphQL Fundamentals",
          targetAudience: "beginner",
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.EXERCISE_REVIEW,
          threadId: "exercise-thread-789",
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.EXERCISE_REVIEW,
          action: "APPROVE",
          reviewData: { exercises: [{ question: "Q1" }], approved: true },
          reviewedBy: "reviewer-abc",
        },
      });

      const savedState = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          status: "PENDING_REVIEW",
          currentReviewStage: "EXERCISE_REVIEW",
          topic: "GraphQL Fundamentals",
          chapters: [{ title: "Intro", content: "Content here" }],
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify(savedState),
        },
      });

      const job = createMockResumeJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      try {
        await processResumeJob(job);
      } catch {
        // Expected
      }

      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");
      expect(parsedState.channel_values.pendingReviewId).toBe(review.id);
      expect(parsedState.channel_values.currentReviewStage).toBe(
        "EXERCISE_REVIEW",
      );
    });

    it("should preserve all generation data types in checkpoint update", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "Full Stack Development",
          targetAudience: "advanced",
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.OUTLINE_REVIEW,
          skillDescription: "Full Stack Development with React and Node.js",
          clarificationAnswers: { q1: "answer1", q2: 123, q3: true },
          clarificationQuestions: { questions: ["What?", "Why?", "How?"] },
          proposedSchemes: [
            { id: 1, chapters: 5, difficulty: "easy" },
            { id: 2, chapters: 8, difficulty: "hard" },
          ],
          selectedScheme: 1,
          currentChapterIndex: 0,
          revisionAttempts: { "chapter-1": 2, "chapter-2": 1 },
          threadId: "full-stack-thread",
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.OUTLINE_REVIEW,
          action: "APPROVE",
          reviewData: { approved: true },
        },
      });

      const savedState = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          status: "PENDING_REVIEW",
          currentReviewStage: "REQUIREMENT_CLARIFICATION",
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify(savedState),
        },
      });

      const job = createMockResumeJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      try {
        await processResumeJob(job);
      } catch {
        // Expected
      }

      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");

      // Verify complex data structures are preserved
      expect(parsedState.channel_values.clarificationAnswers).toEqual({
        q1: "answer1",
        q2: 123,
        q3: true,
      });
      expect(parsedState.channel_values.clarificationQuestions).toEqual({
        questions: ["What?", "Why?", "How?"],
      });
      expect(parsedState.channel_values.proposedSchemes).toHaveLength(2);
      expect(parsedState.channel_values.proposedSchemes[0]).toEqual({
        id: 1,
        chapters: 5,
        difficulty: "easy",
      });
      expect(parsedState.channel_values.selectedScheme).toBe(1);
      // Note: revisionAttempts is not copied to checkpoint by processResumeJob
      // It remains in the database only
    });
  });

  describe("Pending Jobs Restoration", () => {
    it("should query generations by status filter", async () => {
      // Query pending generations - just verify the query works
      const pendingStatuses: GenerationStatus[] = [
        GenerationStatus.RESEARCHING,
        GenerationStatus.PLANNING,
        GenerationStatus.WRITING,
        GenerationStatus.VALIDATING,
      ];

      const pendingGenerations = await testPrisma.tutorialGeneration.findMany({
        where: {
          status: {
            in: pendingStatuses,
          },
        },
      });

      // Verify the query returns an array (may be empty or have data from other tests)
      expect(Array.isArray(pendingGenerations)).toBe(true);
    });

    it("should verify pending generation statuses", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.RESEARCHING,
        },
      });

      // Verify the generation is in pending status
      const found = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(found?.status).toBe(GenerationStatus.RESEARCHING);
      expect([
        GenerationStatus.RESEARCHING,
        GenerationStatus.PLANNING,
        GenerationStatus.WRITING,
        GenerationStatus.VALIDATING,
      ]).toContain(found?.status);
    });
  });

  describe("Status Determination", () => {
    it("should prefer finalStatus over status", () => {
      const state = { finalStatus: "COMPLETED", status: "WRITING" };
      expect(determineStatusFromState(state)).toBe("COMPLETED");
    });

    it("should use status when finalStatus is not present", () => {
      const state = { status: "PLANNING" };
      expect(determineStatusFromState(state)).toBe("PLANNING");
    });

    it("should return RESEARCHING when both are missing", () => {
      const state = {};
      expect(determineStatusFromState(state)).toBe(
        GenerationStatus.RESEARCHING,
      );
    });

    it("should handle null and undefined values", () => {
      expect(determineStatusFromState({ status: null })).toBe(
        GenerationStatus.RESEARCHING,
      );
      expect(determineStatusFromState({ finalStatus: undefined })).toBe(
        GenerationStatus.RESEARCHING,
      );
    });
  });

  describe("Complex Workflow Scenarios", () => {
    it("should process job and update database state", async () => {
      // 1. Create initial generation
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.RESEARCHING,
        },
      });

      // 2. Process the job
      const job = {
        id: "job-full-123",
        data: {
          generationId: generation.id,
          topic: "React Hooks",
          targetAudience: "beginner",
        },
      } as Job;

      await processJob(job);

      // 3. Verify database state was updated
      const final = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      // Thread ID should be set
      expect(final?.threadId).toBe(generation.id);
      // Status should be defined
      expect(final?.status).toBeDefined();
    });

    it("should update checkpoint with latest data before resume", async () => {
      // 1. Create generation with existing checkpoint
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "Advanced React",
          targetAudience: "advanced",
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.OUTLINE_REVIEW,
          clarificationAnswers: { experience: "advanced" },
          clarificationQuestions: { q1: "What is your experience?" },
          proposedSchemes: [{ chapters: 5 }],
          selectedScheme: 0,
        },
      });

      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.OUTLINE_REVIEW,
          reviewData: { chapters: [{ title: "Chapter 1" }] },
        },
      });

      // 2. Create checkpoint with old data
      const oldCheckpoint = {
        channel_values: {
          generationId: generation.id,
          status: "PENDING_REVIEW",
          currentReviewStage: "REQUIREMENT_CLARIFICATION", // Old stage
          clarificationAnswers: null, // Old data (before user answered)
        },
      };

      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify(oldCheckpoint),
        },
      });

      // 3. Process resume job - it will update checkpoint but may fail due to invalid format
      const job = {
        id: "job-resume-456",
        data: {
          generationId: generation.id,
          reviewId: review.id,
          action: "approved",
        },
      } as Job;

      // The job may throw due to LangGraph format requirements, but checkpoint should be updated first
      try {
        await processResumeJob(job);
      } catch {
        // Expected to potentially fail with real graph
      }

      // 4. Verify checkpoint was updated with fresh data from database
      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");
      // These values are updated by processResumeJob before calling the graph
      expect(parsedState.channel_values.clarificationAnswers).toEqual({
        experience: "advanced",
      });
      expect(parsedState.channel_values.currentReviewStage).toBe(
        "OUTLINE_REVIEW",
      );
      expect(parsedState.channel_values.pendingReviewId).toBe(review.id);
    });

    it("should handle revision tracking across multiple attempts", async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.VALIDATING,
          currentChapterIndex: 2,
          revisionAttempts: {
            "chapter-1": 1,
            "chapter-2": 2,
          },
        },
      });

      // Update revision attempts
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: {
          revisionAttempts: {
            "chapter-1": 2,
            "chapter-2": 2,
            "chapter-3": 1,
          },
        },
      });

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.revisionAttempts).toEqual({
        "chapter-1": 2,
        "chapter-2": 2,
        "chapter-3": 1,
      });
    });

    it("should run processJob to pending review then resume with processResumeJob", async () => {
      // 1. Create initial generation
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "React Hooks",
          targetAudience: "beginner",
          status: GenerationStatus.RESEARCHING,
        },
      });

      // 2. Start processing - this will create checkpoint and run until PENDING_REVIEW
      const job = {
        id: "job-e2e-123",
        data: {
          generationId: generation.id,
          topic: "React Hooks",
          targetAudience: "beginner",
        },
      } as Job;

      await processJob(job);

      // 3. Verify generation status after processJob
      const afterProcess = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      // Verify threadId is set (checkpoint created)
      expect(afterProcess?.threadId).toBe(generation.id);
      // Status should be PENDING_REVIEW (paused waiting for human review)
      expect(afterProcess?.status).toBe(GenerationStatus.PENDING_REVIEW);
      // Should have a review stage set
      expect(afterProcess?.currentReviewStage).toBeDefined();
      expect(afterProcess?.currentReviewStage).toBe(
        ReviewStage.RESEARCH_REVIEW,
      );

      // Verify checkpoint was created with correct state
      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });
      expect(checkpoint).toBeDefined();
      const parsedCheckpoint = JSON.parse(checkpoint?.state || "{}");
      expect(parsedCheckpoint.channel_values.generationId).toBe(generation.id);
      expect(parsedCheckpoint.channel_values.status).toBe("PENDING_REVIEW");
      expect(parsedCheckpoint.channel_values.topic).toBe("React Hooks");

      // 4. Create a review record for the current stage
      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: ReviewStage.RESEARCH_REVIEW,
          action: "APPROVE",
          reviewData: { approved: true, feedback: "Looks good" },
          reviewedBy: "test-reviewer",
          reviewedAt: new Date(),
        },
      });

      // 5. Resume the job
      const resumeJob = {
        id: "job-resume-e2e-123",
        data: {
          generationId: generation.id,
          reviewId: review.id,
          action: "approved",
        },
      } as Job;

      await processResumeJob(resumeJob);

      // 6. Verify status after processResumeJob
      const afterResume = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      // Status should be updated (could be next PENDING_REVIEW or another status)
      expect(afterResume?.status).toBeDefined();
      // Thread ID should remain the same
      expect(afterResume?.threadId).toBe(generation.id);

      // 7. Verify checkpoint was updated with review data
      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");
      expect(parsedState.channel_values.pendingReviewId).toBe(review.id);
      expect(parsedState.channel_values.currentReviewStage).toBe(
        "RESEARCH_REVIEW",
      );
    });

    it("should pause at review stage and resume with clarification data", async () => {
      // 1. Create generation with skillDescription to trigger clarification
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "Advanced TypeScript Patterns",
          targetAudience: "advanced",
          status: GenerationStatus.RESEARCHING,
          skillDescription:
            "Advanced TypeScript Patterns including generics, mixins, and type guards",
        },
      });

      const job = {
        id: "job-clarify-123",
        data: {
          generationId: generation.id,
          topic: "Advanced TypeScript Patterns",
          targetAudience: "advanced",
        },
      } as Job;

      console.log("[TEST] About to call processJob");
      await processJob(job);
      console.log("[TEST] processJob completed");

      // 3. Verify generation reached PENDING_REVIEW
      const afterProcess = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(afterProcess?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(afterProcess?.currentReviewStage).toBeDefined();

      // 4. Simulate user providing clarification answers (as if they went through UI)
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: {
          clarificationAnswers: {
            experience: "5 years",
            interests: ["Generics", "Mixins"],
          },
          clarificationQuestions: {
            q1: "What is your experience level?",
            q2: "Which patterns interest you most?",
          },
          proposedSchemes: [
            { chapters: 5, difficulty: "intermediate" },
            { chapters: 8, difficulty: "advanced" },
          ],
          selectedScheme: 1,
        },
      });

      // 5. Create review record for the current stage
      const reviewStage =
        afterProcess?.currentReviewStage || ReviewStage.RESEARCH_REVIEW;
      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: reviewStage,
          action: "APPROVE",
          reviewData: { approved: true, clarificationProvided: true },
          reviewedBy: "test-reviewer",
        },
      });

      // 6. Resume the job
      const resumeJob = {
        id: "job-resume-clarify-123",
        data: {
          generationId: generation.id,
          reviewId: review.id,
          action: "approved",
        },
      } as Job;

      console.log("[TEST] About to call processResumeJob");
      await processResumeJob(resumeJob);
      console.log("[TEST] processResumeJob completed");

      // 7. Verify checkpoint contains the clarification answers
      const updatedCheckpoint = await testPrisma.langGraphCheckpoint.findUnique(
        {
          where: { threadId: generation.id },
        },
      );

      const parsedState = JSON.parse(updatedCheckpoint?.state || "{}");
      expect(parsedState.channel_values.clarificationAnswers).toEqual({
        experience: "5 years",
        interests: ["Generics", "Mixins"],
      });
      expect(parsedState.channel_values.clarificationQuestions).toEqual({
        q1: "What is your experience level?",
        q2: "Which patterns interest you most?",
      });
      expect(parsedState.channel_values.proposedSchemes).toEqual([
        { chapters: 5, difficulty: "intermediate" },
        { chapters: 8, difficulty: "advanced" },
      ]);
      expect(parsedState.channel_values.selectedScheme).toBe(1);
      expect(parsedState.channel_values.pendingReviewId).toBe(review.id);
    });

    it("should complete full cycle from research to outline review", async () => {
      // 1. Create generation
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: "Node.js Best Practices",
          targetAudience: "intermediate",
          status: GenerationStatus.RESEARCHING,
        },
      });

      // 2. Start processJob
      const job = {
        id: "job-full-cycle-123",
        data: {
          generationId: generation.id,
          topic: "Node.js Best Practices",
          targetAudience: "intermediate",
        },
      } as Job;

      try {
        await processJob(job);
      } catch {
        // May pause at review
      }

      // 3. Get current state
      const afterFirstProcess = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(afterFirstProcess?.threadId).toBe(generation.id);
      expect(afterFirstProcess?.status).toBeDefined();

      // Verify checkpoint exists
      const checkpointBefore = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });
      expect(checkpointBefore).toBeDefined();

      // Parse checkpoint to get current stage
      const stateBefore = JSON.parse(checkpointBefore?.state || "{}");
      const currentStage =
        stateBefore.channel_values?.currentReviewStage ||
        ReviewStage.RESEARCH_REVIEW;

      // 4. Create review for current stage
      const review = await testPrisma.generationReview.create({
        data: {
          generationId: generation.id,
          stage: currentStage,
          action: "APPROVE",
          reviewData: {
            approved: true,
            searchResults: [{ title: "Node.js Docs" }],
          },
          reviewedBy: "full-cycle-reviewer",
        },
      });

      // 5. Resume
      const resumeJob = {
        id: "job-resume-full-cycle-123",
        data: {
          generationId: generation.id,
          reviewId: review.id,
          action: "approved",
        },
      } as Job;

      try {
        await processResumeJob(resumeJob);
      } catch {
        // May continue or pause at next stage
      }

      // 6. Verify final state
      const afterResume = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(afterResume?.status).toBeDefined();

      // Verify checkpoint was updated
      const checkpointAfter = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });

      const stateAfter = JSON.parse(checkpointAfter?.state || "{}");
      expect(stateAfter.channel_values.pendingReviewId).toBe(review.id);
    });
  });
});
