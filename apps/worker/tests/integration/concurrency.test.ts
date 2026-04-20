/**
 * Concurrency Tests
 * Tests for concurrent job handling and race conditions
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
import { GenerationStatus } from "@prisma/client";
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
import { createTestGeneration, createMockJob } from "./helpers.js";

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

// Mock @agent/shared - this file uses an isolated mock of createTutorialGraph
// so it doesn't affect other test files
vi.mock("@agent/shared", async () => {
  const actual = await vi.importActual("@agent/shared");
  const mockedGraph = {
    invoke: vi.fn().mockResolvedValue({
      status: GenerationStatus.PENDING_REVIEW,
      currentChapterIndex: 0,
      revisionAttempts: {},
      currentReviewStage: null,
      pendingReviewId: null,
    }),
  };
  return {
    ...actual,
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
    // Isolated mock for this test file: bypasses slow graph.invoke
    createTutorialGraph: vi.fn().mockReturnValue(mockedGraph),
    createTracedTutorialGraph: vi.fn().mockReturnValue(mockedGraph),
  };
});

describe("Concurrency Tests", () => {
  beforeAll(async () => {
    await setupIntegrationTests();
    setPrismaClient(testPrisma);
    initializeNodePrismaClients(testPrisma);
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
    const { getSearchResultsForPlanner } = await import("@agent/shared/config");
    vi.mocked(getSearchResultsForPlanner as any).mockResolvedValue([
      { title: "React Docs", url: "https://react.dev", snippet: "React documentation", isOfficial: true, sourceType: "OFFICIAL", domainScore: 90 },
    ]);
    mockInvoke.mockResolvedValue({
      content: JSON.stringify([
        { id: "q1", text: "What is your experience?", type: "text" },
      ]),
    });
  });

  describe("Rapid Job Submissions", () => {
    it("should handle rapid successive job submissions", async () => {
      const generation = await createTestGeneration(testPrisma, {
        topic: "React Basics",
        targetAudience: "beginner",
        status: GenerationStatus.RESEARCHING,
      });

      // Create multiple jobs for the same generation
      const jobs = Array(3).fill(null).map((_, i) =>
        createMockJob({
          generationId: generation.id,
          topic: "React Basics",
          targetAudience: "beginner",
          attempt: i,
        })
      );

      // Process all jobs concurrently
      const results = await Promise.allSettled(
        jobs.map(job => processJob(job))
      );

      // All should complete without throwing
      // Some may fail due to race conditions but shouldn't crash
      const fulfilled = results.filter(r => r.status === "fulfilled");
      // With mocked createTutorialGraph, all should fulfill quickly
      expect(fulfilled.length).toBe(3);
    }, 20000);
  });
});
