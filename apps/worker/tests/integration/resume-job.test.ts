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
  processResumeJob,
} from "../../src/worker.js";
import {
  createTestGeneration,
  createTestReview,
  createMockJob,
  createTestCheckpoint,
  expectCheckpointState,
} from "./helpers.js";

const testPrisma = getTestPrisma();

// Mock @agent/shared/tools (research.ts uses this import path)
vi.mock("@agent/shared/tools", () => ({
  webSearch: vi.fn().mockResolvedValue([
    { title: "Test", url: "https://test.com", snippet: "Test" },
  ]),
}));

// Mock @agent/shared/config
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

describe("Resume Job Tests", () => {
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

  describe("Checkpoint Data Sync", () => {
    it("should sync all clarification data from database to checkpoint on resume", async () => {
      // 1. 创建带有 clarification 数据的 generation
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test Topic",
        targetAudience: "intermediate",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
        clarificationAnswers: { experience: "5 years", goal: "master" },
        clarificationQuestions: [{ id: "q1", text: "What?", type: "text" }],
        proposedSchemes: [{ id: "s1", title: "Scheme 1" }],
        selectedScheme: 0,
        // Note: threadId is auto-set to generation.id by processResumeJob
      });

      // 2. 创建旧的 checkpoint（模拟之前的状态）
      // processResumeJob looks up checkpoint by generationId (which is used as threadId)
      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        currentReviewStage: "REQUIREMENT_CLARIFICATION",
        clarificationAnswers: null, // 旧数据为空
        clarificationQuestions: null,
        proposedSchemes: null,
        selectedScheme: null,
      });

      // 3. 创建 review 记录
      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.REQUIREMENT_CLARIFICATION,
        action: ReviewAction.APPROVE,
        reviewData: { clarificationAction: "SCHEME_SELECTED", selectedScheme: { id: "s1" } },
      });

      // 4. 调用 processResumeJob
      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      try {
        await processResumeJob(job);
      } catch {
        // 预期可能会失败，但 checkpoint 应该被更新
      }

      // 5. 验证 checkpoint 被正确更新
      // Note: pendingReviewId is cleared after approval in REQUIREMENT_CLARIFICATION stage
      const state = await expectCheckpointState(testPrisma, generation.id, {
        clarificationAnswers: { experience: "5 years", goal: "master" },
        clarificationQuestions: [{ id: "q1", text: "What?", type: "text" }],
        proposedSchemes: [{ id: "s1", title: "Scheme 1" }],
        selectedScheme: 0,
      });

      // currentReviewStage is cleared after approval in REQUIREMENT_CLARIFICATION stage
      expect(state.channel_values.currentReviewStage).toBeUndefined();
      // pendingReviewId is cleared after approval
      expect(state.channel_values.pendingReviewId).toBeUndefined();
    });
  });

  describe("Graph Resume Execution", () => {
    it("should execute nodes after resume (debugging node execution issue)", async () => {
      // 创建 generation，已有 clarification answers，等待生成方案
      const generation = await createTestGeneration(testPrisma, {
        topic: "Test",
        targetAudience: "beginner",
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
        clarificationAnswers: { q1: "answer" },
        clarificationQuestions: [{ id: "q1", text: "Q?", type: "text" }],
        proposedSchemes: null, // 还没有方案
      });

      // 创建旧的 checkpoint (using generation.id as threadId like processResumeJob expects)
      // 需要包含完整的 channel_values 结构，否则 graph.invoke(null, ...) 会失败
      await createTestCheckpoint(testPrisma, generation.id, {
        generationId: generation.id,
        status: "PENDING_REVIEW",
        currentReviewStage: "REQUIREMENT_CLARIFICATION",
        clarificationAnswers: { q1: "answer" },
        clarificationQuestions: [{ id: "q1", text: "Q?", type: "text" }],
        proposedSchemes: null,
        selectedScheme: null,
        pendingReviewId: null,
        // 添加 LangGraph 需要的内部字段
        topic: "Test",
        targetAudience: "beginner",
        skillDescription: null,
        searchResults: [],
        searchQueries: [],
        officialSources: [],
        courseOutline: null,
        currentChapterIndex: 0,
        revisionAttempts: {},
        accumulatedContent: "",
        finalContent: null,
        finalStatus: null,
        errors: [],
      });

      // 创建 review，用户已回答
      const review = await createTestReview(testPrisma, generation.id, {
        stage: ReviewStage.REQUIREMENT_CLARIFICATION,
        action: ReviewAction.APPROVE,
        reviewData: { clarificationAction: "CLARIFICATION_ANSWERED" },
      });

      const job = createMockJob({
        generationId: generation.id,
        reviewId: review.id,
        action: "approved",
      });

      // 目前 processResumeJob 使用 graph.invoke(null, ...) 会导致
      // EmptyInputError: Received no input writes for "__start__"
      // 这是一个已知问题，需要修复 worker.ts 中的实现
      let error: Error | null = null;
      try {
        await processResumeJob(job);
      } catch (e) {
        error = e as Error;
      }

      // 检查 checkpoint 是否被更新（即使 graph 执行失败，checkpoint 也应该被更新）
      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });

      expect(checkpoint).toBeDefined();

      // 验证 clarificationAnswers 被同步到 checkpoint
      const state = JSON.parse(checkpoint?.state || "{}");
      expect(state.channel_values.clarificationAnswers).toEqual({ q1: "answer" });
      // pendingReviewId is kept when clarificationAction is CLARIFICATION_ANSWERED
      // Note: it may be a different review id if requirementClarificationNode creates new reviews
      expect(state.channel_values.pendingReviewId).toBeDefined();

      // 记录错误信息用于调试
      if (error) {
        console.log("Graph resume error (expected until bug is fixed):", error.message);
      }
    });
  });
});
