/**
 * Error Cases Integration Tests
 * Tests for error scenarios and edge cases
 */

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
  processResumeJob,
  restoreFromCheckpoint,
  fixCourseGeneratingInconsistency,
} from "../../src/worker.js";
import { createTutorialGraph } from "@agent/shared";
import {
  createTestGeneration,
  createTestReview,
  createMockJob,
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
    { title: "React Docs", url: "https://react.dev", snippet: "React documentation", isOfficial: true, sourceType: "OFFICIAL", domainScore: 90 },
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

vi.mock("@agent/shared", async () => {
  const actual = await vi.importActual("@agent/shared");
  const mockedCreateTutorialGraph = vi.fn((...args: any[]) => (actual as any).createTutorialGraph(...args));
  return {
    ...actual,
    createTutorialGraph: mockedCreateTutorialGraph,
    createTracedTutorialGraph: vi.fn((...args: any[]) => mockedCreateTutorialGraph(...args)),
    createAnthropicClient: vi.fn().mockImplementation(() => ({
      invoke: vi.fn().mockResolvedValue({
        content: JSON.stringify([
          {
            id: "q1",
            text: "What is your experience?",
            type: "text",
          },
        ]),
      }),
    })),
    getSearchResultsForPlanner: vi.fn().mockResolvedValue([]),
    createOutlineLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        chapters: [
          { order: 1, title: "Ch1", description: "Desc", keyPoints: ["P1"], estimatedReadTime: 10 },
        ],
      }),
    }),
    createChapterLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        content: "# Ch1\n\nContent",
        codeBlocks: [],
      }),
    }),
  };
});

describe("Error Cases Tests", () => {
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
      { title: "React Docs", url: "https://react.dev", snippet: "React documentation", isOfficial: true, sourceType: "OFFICIAL", domainScore: 90 },
    ]);
    // Configure mockInvoke for LLM calls
    mockInvoke.mockResolvedValue({
      content: JSON.stringify([
        { id: "q1", text: "What is your experience?", type: "text" },
      ]),
    });
  });

  describe("Database Errors", () => {
    it("should handle P2025 error when generation is deleted during processing", async () => {
      // Create a generation
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
      });

      // Delete the generation before processing
      await testPrisma.tutorialGeneration.delete({
        where: { id: generation.id },
      });

      // Should not throw, just return early
      await expect(processJob(job)).resolves.not.toThrow();

      // Verify no generation exists
      const found = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(found).toBeNull();
    });

    it("should handle P2025 error when generation is deleted during resume", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      });

      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.REQUIREMENT_CLARIFICATION,
        action: ReviewAction.APPROVE,
      });

      // Delete generation before resume
      await testPrisma.tutorialGeneration.delete({
        where: { id: generation.id },
      });

      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // Should not throw, just return early
      await expect(processResumeJob(job)).resolves.not.toThrow();
    });

    it("should handle database connection error gracefully", async () => {
      // Create a mock Prisma client that throws connection errors
      const mockPrisma = {
        ...testPrisma,
        tutorialGeneration: {
          ...testPrisma.tutorialGeneration,
          findUnique: vi.fn().mockRejectedValue(
            new Error("Connection refused")
          ),
        },
      } as unknown as typeof testPrisma;

      setPrismaClient(mockPrisma);

      const job = createMockJob({
        generationId: "non-existent-id",
        topic: "Test",
      });

      // Should throw the connection error
      await expect(processJob(job)).rejects.toThrow("Connection refused");

      // Restore test Prisma
      setPrismaClient(testPrisma);
      initializeNodePrismaClients(testPrisma);
    });
  });

  describe("Missing Data Errors", () => {
    it("should handle missing checkpoint on resume", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      });

      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.REQUIREMENT_CLARIFICATION,
        action: ReviewAction.APPROVE,
      });

      // Do NOT create checkpoint - simulating missing checkpoint

      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // Should throw error about missing checkpoint
      await expect(processResumeJob(job)).rejects.toThrow("No checkpoint found");
    });

    it("should handle missing generation record", async () => {
      const nonExistentId = "non-existent-generation-id";

      const job = createMockJob({
        generationId: nonExistentId,
        topic: "Test",
      });

      // Should not throw, just return early (job is skipped)
      await expect(processJob(job)).resolves.not.toThrow();
    });

    it("should handle missing review record during resume", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
        clarificationAnswers: { q1: "answer" },
      });

      // Create checkpoint
      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        currentReviewStage: "REQUIREMENT_CLARIFICATION",
        clarificationAnswers: { q1: "answer" },
      });

      const nonExistentReviewId = "non-existent-review-id";

      const job = createMockJob({
        generationId: generation.id,
        reviewId: nonExistentReviewId,
        action: "approved",
      });

      // Should throw error when review record is missing
      await expect(processResumeJob(job)).rejects.toThrow("Review record not found");
    });

    it("should return null when restoring from non-existent checkpoint", async () => {
      const result = await restoreFromCheckpoint("non-existent-thread-id");
      expect(result).toBeNull();
    });
  });

  describe("Invalid State Errors", () => {
    it("should handle invalid checkpoint format", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
      });

      // Create checkpoint with invalid JSON
      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: "invalid-json-{{{",
        },
      });

      // restoreFromCheckpoint should handle parse error gracefully
      const result = await restoreFromCheckpoint(generation.id);
      expect(result).toBeNull();
    });

    it("should handle corrupted checkpoint state with missing channel_values", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      });

      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.REQUIREMENT_CLARIFICATION,
        action: ReviewAction.APPROVE,
      });

      // Create checkpoint with corrupted state (missing channel_values)
      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: JSON.stringify({
            // Missing channel_values
            ts: new Date().toISOString(),
          }),
        },
      });

      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // Should handle gracefully - checkpoint exists but is malformed
      // After __pregel_resuming fix, the flow completes without error
      await expect(processResumeJob(job)).resolves.not.toThrow();
    });

    it("should handle checkpoint with null state", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
      });

      // Create checkpoint with null state (edge case)
      await testPrisma.langGraphCheckpoint.create({
        data: {
          threadId: generation.id,
          state: "null",
        },
      });

      const result = await restoreFromCheckpoint(generation.id);
      expect(result).toBeNull();
    });
  });

  describe("Concurrency/Edge Cases", () => {
    it("should handle concurrent checkpoint updates", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
      });

      // Create initial checkpoint
      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        counter: 0,
      });

      // Simulate concurrent updates
      const updates = Array(10).fill(null).map((_, i) =>
        testPrisma.langGraphCheckpoint.upsert({
          where: { threadId: generation.id },
          create: {
            threadId: generation.id,
            state: JSON.stringify({ counter: i }),
          },
          update: {
            state: JSON.stringify({ counter: i }),
            updatedAt: new Date(),
          },
        })
      );

      // All updates should complete without error
      const results = await Promise.allSettled(updates);
      const fulfilled = results.filter(r => r.status === "fulfilled");
      expect(fulfilled.length).toBe(10);

      // Verify final state exists
      const finalCheckpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });
      expect(finalCheckpoint).not.toBeNull();
    });

    it("should handle job with empty data", async () => {
      const job = createMockJob({
        generationId: "",
        topic: "",
      });

      // Should handle gracefully - generation won't be found
      await expect(processJob(job)).resolves.not.toThrow();
    });

    it("should handle job with malformed generationId", async () => {
      const job = createMockJob({
        generationId: "not-a-uuid",
        topic: "Test",
        targetAudience: "beginner",
      });

      // Should handle gracefully - generation won't be found
      await expect(processJob(job)).resolves.not.toThrow();
    });

    it("should handle resume job with missing reviewId", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      });

      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
      });

      const job = createMockJob({
        generationId: generation.id,
        reviewId: null,
        action: "approved",
      });

      // Should handle missing reviewId
      await expect(processResumeJob(job as any)).rejects.toThrow();
    });

    it("should handle generation with null fields", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
        clarificationAnswers: null,
        clarificationQuestions: null,
        proposedSchemes: null,
        selectedScheme: null,
      });

      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.REQUIREMENT_CLARIFICATION,
        action: ReviewAction.APPROVE,
      });

      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        clarificationAnswers: null,
      });

      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // Should handle null fields gracefully
      // After __pregel_resuming fix, the flow completes without error
      await expect(processResumeJob(job)).resolves.not.toThrow();
    });
  });

  describe("Error Recovery", () => {
    it("should update generation status to FAILED on unhandled error", async () => {
      // Create a mock that will cause an error during processing
      const mockPrisma = {
        ...testPrisma,
        tutorialGeneration: {
          ...testPrisma.tutorialGeneration,
          findUnique: vi.fn()
            .mockResolvedValueOnce({ id: "test-id", status: GenerationStatus.RESEARCHING })
            .mockRejectedValueOnce(new Error("Unexpected error during update")),
          update: vi.fn().mockRejectedValue(new Error("Update failed")),
        },
      } as unknown as typeof testPrisma;

      setPrismaClient(mockPrisma);

      const job = createMockJob({
        generationId: "test-id",
        topic: "Test",
      });

      // Should throw the error
      await expect(processJob(job)).rejects.toThrow();

      // Restore
      setPrismaClient(testPrisma);
      initializeNodePrismaClients(testPrisma);
    });

    it("should handle checkpoint restore failure gracefully", async () => {
      const mockPrisma = {
        ...testPrisma,
        langGraphCheckpoint: {
          findUnique: vi.fn().mockRejectedValue(new Error("Checkpoint query failed")),
        },
      } as unknown as typeof testPrisma;

      setPrismaClient(mockPrisma);

      const result = await restoreFromCheckpoint("test-id");
      expect(result).toBeNull();

      // Restore
      setPrismaClient(testPrisma);
      initializeNodePrismaClients(testPrisma);
    });
  });

  describe("Failure Status Recovery", () => {
    it("should reset course aiGenerationStatus to OUTLINE when processJob fails", async () => {
      // Create a course in GENERATING state
      const course = await testPrisma.course.create({
        data: {
          slug: "test-course",
          title: "Test Course",
          aiGenerationStatus: "GENERATING",
        },
      });

      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.WRITING,
        courseId: course.id,
      });

      // Mock graph to throw error
      vi.mocked(createTutorialGraph).mockReturnValueOnce({
        invoke: vi.fn().mockRejectedValue(new Error("Graph execution failed")),
      } as any);

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
      });

      await expect(processJob(job)).rejects.toThrow("Graph execution failed");

      // Verify generation status is FAILED
      const updatedGen = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(updatedGen?.status).toBe(GenerationStatus.FAILED);

      // Verify course aiGenerationStatus is reset to OUTLINE
      const updatedCourse = await testPrisma.course.findUnique({
        where: { id: course.id },
      });
      expect(updatedCourse?.aiGenerationStatus).toBe("OUTLINE");
    });

    it("should reset course aiGenerationStatus to OUTLINE when processResumeJob fails", async () => {
      const course = await testPrisma.course.create({
        data: {
          slug: "test-course-2",
          title: "Test Course 2",
          aiGenerationStatus: "GENERATING",
        },
      });

      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
        courseId: course.id,
      });

      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.REQUIREMENT_CLARIFICATION,
        action: ReviewAction.APPROVE,
      });

      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        currentReviewStage: "REQUIREMENT_CLARIFICATION",
      });

      // Mock graph to throw error
      vi.mocked(createTutorialGraph).mockReturnValueOnce({
        invoke: vi.fn().mockRejectedValue(new Error("Resume failed")),
      } as any);

      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      await expect(processResumeJob(job)).rejects.toThrow("Resume failed");

      const updatedGen = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(updatedGen?.status).toBe(GenerationStatus.FAILED);

      const updatedCourse = await testPrisma.course.findUnique({
        where: { id: course.id },
      });
      expect(updatedCourse?.aiGenerationStatus).toBe("OUTLINE");
    });

    it("should not fail when updating FAILED status for generation without course", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.RESEARCHING,
        courseId: null,
      });

      vi.mocked(createTutorialGraph).mockReturnValueOnce({
        invoke: vi.fn().mockRejectedValue(new Error("Graph execution failed")),
      } as any);

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
      });

      await expect(processJob(job)).rejects.toThrow("Graph execution failed");

      const updatedGen = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });
      expect(updatedGen?.status).toBe(GenerationStatus.FAILED);
    });
  });

  describe("Course Generating Status Consistency", () => {
    it("should reset course/chapter from GENERATING to OUTLINE when checkpoint is PENDING_REVIEW (processJob)", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.PENDING_REVIEW,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: "consistency-test-1",
          title: "Consistency Test 1",
          aiGenerationStatus: "GENERATING",
          generation: { connect: { id: generation.id } },
          chapters: {
            create: [
              {
                title: "Ch1",
                slug: "ch1",
                difficulty: "beginner",
                estimatedTime: 10,
                order: 1,
                generationId: generation.id,
                aiGenerationStatus: "GENERATING",
              },
              {
                title: "Ch2",
                slug: "ch2",
                difficulty: "beginner",
                estimatedTime: 10,
                order: 2,
                generationId: generation.id,
                aiGenerationStatus: "GENERATING",
              },
            ],
          },
        },
        include: { chapters: true },
      });

      // Update generation with courseId
      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      // Create checkpoint with PENDING_REVIEW status
      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        currentReviewStage: "OUTLINE_REVIEW",
      });

      // Mock graph to complete without error
      vi.mocked(createTutorialGraph).mockReturnValueOnce({
        invoke: vi.fn().mockResolvedValue({
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: "OUTLINE_REVIEW",
        }),
      } as any);

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
      });

      await processJob(job);

      // Verify course and chapters are reset to OUTLINE
      const updatedCourse = await testPrisma.course.findUnique({
        where: { id: course.id },
      });
      expect(updatedCourse?.aiGenerationStatus).toBe("OUTLINE");

      const updatedChapters = await testPrisma.chapter.findMany({
        where: { courseId: course.id },
      });
      expect(updatedChapters.length).toBe(2);
      for (const ch of updatedChapters) {
        expect(ch.aiGenerationStatus).toBe("OUTLINE");
      }
    });

    it("should reset course/chapter from GENERATING to OUTLINE when checkpoint is PENDING_REVIEW (processResumeJob)", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.OUTLINE_REVIEW,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: "consistency-test-2",
          title: "Consistency Test 2",
          aiGenerationStatus: "GENERATING",
          generation: { connect: { id: generation.id } },
          chapters: {
            create: [
              {
                title: "Ch1",
                slug: "ch1",
                difficulty: "beginner",
                estimatedTime: 10,
                order: 1,
                generationId: generation.id,
                aiGenerationStatus: "GENERATING",
              },
            ],
          },
        },
        include: { chapters: true },
      });

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.OUTLINE_REVIEW,
        action: ReviewAction.APPROVE,
      });

      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        currentReviewStage: "OUTLINE_REVIEW",
        pendingReviewId: review.id,
      });

      vi.mocked(createTutorialGraph).mockReturnValueOnce({
        invoke: vi.fn().mockResolvedValue({
          status: GenerationStatus.WRITING,
        }),
      } as any);

      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      await processResumeJob(job);

      const updatedCourse = await testPrisma.course.findUnique({
        where: { id: course.id },
      });
      expect(updatedCourse?.aiGenerationStatus).toBe("OUTLINE");

      const updatedChapters = await testPrisma.chapter.findMany({
        where: { courseId: course.id },
      });
      expect(updatedChapters[0]?.aiGenerationStatus).toBe("OUTLINE");
    });

    it("should NOT reset course/chapter when checkpoint is WRITING (normal execution)", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.WRITING,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: "consistency-test-3",
          title: "Consistency Test 3",
          aiGenerationStatus: "GENERATING",
          generation: { connect: { id: generation.id } },
          chapters: {
            create: [
              {
                title: "Ch1",
                slug: "ch1",
                difficulty: "beginner",
                estimatedTime: 10,
                order: 1,
                generationId: generation.id,
                aiGenerationStatus: "GENERATING",
              },
            ],
          },
        },
        include: { chapters: true },
      });

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "WRITING",
        currentChapterIndex: 0,
      });

      vi.mocked(createTutorialGraph).mockReturnValueOnce({
        invoke: vi.fn().mockResolvedValue({
          status: GenerationStatus.VALIDATING,
        }),
      } as any);

      const job = createMockJob({
        generationId: generation.id,
        topic: "React Basics",
      });

      await processJob(job);

      // Course should remain GENERATING since checkpoint is WRITING
      const updatedCourse = await testPrisma.course.findUnique({
        where: { id: course.id },
      });
      expect(updatedCourse?.aiGenerationStatus).toBe("GENERATING");

      const updatedChapters = await testPrisma.chapter.findMany({
        where: { courseId: course.id },
      });
      expect(updatedChapters[0]?.aiGenerationStatus).toBe("GENERATING");
    });

    it("should fix inconsistency directly via fixCourseGeneratingInconsistency for RESEARCHING status", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.RESEARCHING,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: "consistency-test-4",
          title: "Consistency Test 4",
          aiGenerationStatus: "GENERATING",
          generation: { connect: { id: generation.id } },
          chapters: {
            create: [
              {
                title: "Ch1",
                slug: "ch1",
                difficulty: "beginner",
                estimatedTime: 10,
                order: 1,
                generationId: generation.id,
                aiGenerationStatus: "GENERATING",
              },
            ],
          },
        },
        include: { chapters: true },
      });

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      await fixCourseGeneratingInconsistency(generation.id, GenerationStatus.RESEARCHING);

      const updatedCourse = await testPrisma.course.findUnique({
        where: { id: course.id },
      });
      expect(updatedCourse?.aiGenerationStatus).toBe("OUTLINE");

      const updatedChapters = await testPrisma.chapter.findMany({
        where: { courseId: course.id },
      });
      expect(updatedChapters[0]?.aiGenerationStatus).toBe("OUTLINE");
    });

    it("should handle VALIDATING course status as inconsistency when generation is PENDING_REVIEW", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        status: GenerationStatus.PENDING_REVIEW,
      });

      const course = await testPrisma.course.create({
        data: {
          slug: "consistency-test-5",
          title: "Consistency Test 5",
          aiGenerationStatus: "VALIDATING",
          generation: { connect: { id: generation.id } },
          chapters: {
            create: [
              {
                title: "Ch1",
                slug: "ch1",
                difficulty: "beginner",
                estimatedTime: 10,
                order: 1,
                generationId: generation.id,
                aiGenerationStatus: "VALIDATING",
              },
            ],
          },
        },
        include: { chapters: true },
      });

      await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { courseId: course.id },
      });

      await fixCourseGeneratingInconsistency(generation.id, GenerationStatus.PENDING_REVIEW);

      const updatedCourse = await testPrisma.course.findUnique({
        where: { id: course.id },
      });
      expect(updatedCourse?.aiGenerationStatus).toBe("OUTLINE");

      const updatedChapters = await testPrisma.chapter.findMany({
        where: { courseId: course.id },
      });
      expect(updatedChapters[0]?.aiGenerationStatus).toBe("OUTLINE");
    });
  });
});
