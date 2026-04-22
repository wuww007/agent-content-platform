/**
 * Worker 集成测试辅助函数
 * 提供常用的测试数据创建和状态验证函数
 */

import { Job } from "bullmq";
import { PrismaClient, GenerationStatus, ReviewStage, ReviewAction } from "@prisma/client";
import { expect } from "vitest";

// 类型定义
export interface TestGenerationOptions {
  topic?: string;
  targetAudience?: string;
  skillDescription?: string | null;
  status?: GenerationStatus;
  currentReviewStage?: ReviewStage | null;
  clarificationAnswers?: Record<string, string> | null;
  clarificationQuestions?: Array<{ id: string; text: string; type: string }> | null;
  proposedSchemes?: unknown[] | null;
  selectedScheme?: unknown | null;
  currentChapterIndex?: number;
  revisionAttempts?: Record<string, number> | null;
  threadId?: string | null;
  researchApproved?: boolean;
  outlineApproved?: boolean;
  courseId?: string | null;
}

export interface TestReviewOptions {
  stage: ReviewStage;
  action?: ReviewAction;
  reviewData?: unknown;
  reviewedBy?: string;
  comment?: string;
}

/**
 * 创建测试用的 generation 记录
 */
export async function createTestGeneration(
  prisma: PrismaClient,
  options: TestGenerationOptions = {}
) {
  const defaults = {
    topic: "React Hooks",
    targetAudience: "beginner",
    status: GenerationStatus.RESEARCHING,
  };

  return prisma.tutorialGeneration.create({
    data: {
      ...defaults,
      ...options,
    } as any,
  });
}

/**
 * 创建测试用的 review 记录
 */
export async function createTestReview(
  prisma: PrismaClient,
  generationId: string,
  options: TestReviewOptions
) {
  return prisma.generationReview.create({
    data: {
      generationId,
      stage: options.stage,
      action: options.action,
      reviewData: (options.reviewData || {}) as any,
      reviewedBy: options.reviewedBy,
      comment: options.comment,
    },
  });
}

/**
 * 创建 Mock Job 对象
 */
export function createMockJob<T>(data: T): Job<T> {
  return {
    id: `job-${Date.now()}`,
    data,
  } as Job<T>;
}

/**
 * 创建测试用的 checkpoint
 * 包含 LangGraph 所需的所有字段
 */
export async function createTestCheckpoint(
  prisma: PrismaClient,
  threadId: string,
  channelValues: Record<string, unknown>
) {
  const checkpointState = {
    ts: new Date().toISOString(),
    channel_values: channelValues,
    channel_versions: {},
    versions_seen: {},
    pending_sends: [],
  };

  return prisma.langGraphCheckpoint.create({
    data: {
      threadId,
      state: JSON.stringify(checkpointState),
    },
  });
}

/**
 * 验证 generation 状态
 */
export async function expectGenerationStatus(
  prisma: PrismaClient,
  generationId: string,
  expectedStatus: GenerationStatus
) {
  const generation = await prisma.tutorialGeneration.findUnique({
    where: { id: generationId },
  });
  expect(generation?.status).toBe(expectedStatus);
  return generation;
}

/**
 * 验证 checkpoint 内容
 */
export async function expectCheckpointState(
  prisma: PrismaClient,
  threadId: string,
  expectedValues: Record<string, unknown>
) {
  const checkpoint = await prisma.langGraphCheckpoint.findUnique({
    where: { threadId },
  });
  expect(checkpoint).not.toBeNull();

  const state = JSON.parse(checkpoint?.state || "{}");
  expect(state.channel_values).toMatchObject(expectedValues);
  return state;
}

/**
 * 等待并重试异步操作
 */
export async function retryAsync<T>(
  fn: () => Promise<T>,
  options: { retries?: number; delay?: number } = {}
): Promise<T> {
  const { retries = 3, delay = 100 } = options;
  let lastError: Error | undefined;

  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      if (i < retries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}

/**
 * 创建模拟的 clarification 问题
 */
export function createMockClarificationQuestions(): Array<{
  id: string;
  text: string;
  type: "single_choice" | "multiple_choice" | "text";
  options?: Array<{ value: string; label: string }>;
}> {
  return [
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
  ];
}

/**
 * 创建模拟的教程方案
 */
export function createMockProposedSchemes(): Array<{
  id: string;
  title: string;
  description: string;
  targetAudience: string;
  learningObjectives: string[];
  estimatedDuration: string;
  prerequisites: string[];
  searchKeywords: string[];
}> {
  return [
    {
      id: "scheme-1",
      title: "Beginner Guide",
      description: "A guide for beginners",
      targetAudience: "beginner",
      learningObjectives: ["Learn basics"],
      estimatedDuration: "4 hours",
      prerequisites: [],
      searchKeywords: ["beginner"],
    },
    {
      id: "scheme-2",
      title: "Advanced Guide",
      description: "A guide for advanced users",
      targetAudience: "advanced",
      learningObjectives: ["Master advanced topics"],
      estimatedDuration: "8 hours",
      prerequisites: ["Basic knowledge"],
      searchKeywords: ["advanced"],
    },
  ];
}
