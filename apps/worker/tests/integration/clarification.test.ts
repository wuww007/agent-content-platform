import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";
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
  processJob,
} from "../../src/worker.js";
import {
  createTestGeneration,
  createMockJob,
  expectGenerationStatus,
} from "./helpers.js";

const testPrisma = getTestPrisma();

// Mock webSearch and other tools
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
  return {
    ...actual,
    getSearchResultsForPlanner: vi.fn().mockResolvedValue([]),
    createOutlineLLM: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        chapters: [
          {
            order: 1,
            title: "Ch1",
            description: "Desc",
            keyPoints: ["P1"],
            estimatedReadTime: 10,
          },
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

describe("Clarification Tests", () => {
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
    const { webSearch } = await import("@agent/shared/tools");
    vi.mocked(getSearchResultsForPlanner as any).mockResolvedValue([
      { title: "React Docs", url: "https://react.dev", snippet: "React documentation", isOfficial: true, sourceType: "OFFICIAL", domainScore: 90 },
    ]);
    vi.mocked(webSearch as any).mockResolvedValue([
      { title: "Test", url: "https://test.com", snippet: "Test" },
    ]);
    // Configure mockInvoke for clarification questions
    mockInvoke.mockResolvedValue({
      content: JSON.stringify([
        {
          id: "q1",
          text: "What is your experience?",
          type: "text",
        },
      ]),
    });
  });

  describe("Skip Clarification", () => {
    it("should skip clarification when no skillDescription provided", async () => {
      // 创建不带 skillDescription 的 generation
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

      // 验证没有经过 clarification 阶段，直接到达 PENDING_REVIEW
      const updated = await expectGenerationStatus(
        testPrisma,
        generation.id,
        GenerationStatus.PENDING_REVIEW,
      );

      // clarificationQuestions 应该为空
      expect(updated?.clarificationQuestions).toBeNull();
    });
  });

  describe("Generate Clarification Questions", () => {
    it("should generate clarification questions and pause for human review", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "Advanced TypeScript",
        targetAudience: "advanced",
        skillDescription: "Advanced TypeScript patterns including generics",
        status: GenerationStatus.RESEARCHING,
      });

      const job = createMockJob({
        generationId: generation.id,
        topic: "Advanced TypeScript",
        targetAudience: "advanced",
        skillDescription: "Advanced TypeScript patterns including generics",
      });

      await processJob(job);

      // 验证进入 PENDING_REVIEW 状态
      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(updated?.currentReviewStage).toBe(
        ReviewStage.REQUIREMENT_CLARIFICATION,
      );
      expect(updated?.clarificationQuestions).toBeDefined();
      expect(Array.isArray(updated?.clarificationQuestions)).toBe(true);

      // 验证 checkpoint 中有 pendingReviewId
      const checkpoint = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId: generation.id },
      });
      expect(checkpoint).toBeDefined();

      const state = JSON.parse(checkpoint?.state || "{}");
      expect(state.channel_values.pendingReviewId).toBeDefined();
      expect(state.channel_values.currentReviewStage).toBe(
        ReviewStage.REQUIREMENT_CLARIFICATION,
      );
    });
  });
});
