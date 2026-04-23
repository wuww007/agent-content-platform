// Set LangSmith project name based on environment
const env = process.env.NODE_ENV || 'development';
process.env.LANGCHAIN_PROJECT = process.env.LANGCHAIN_PROJECT || `course-generation-${env}`;

import { Worker, Job, Queue } from "bullmq";
import { GenerationStatus, PrismaClient, Prisma } from "@prisma/client";
import { Command } from "@langchain/langgraph";
import {
  createTracedTutorialGraph,
  createInitialState,
  logger,
  setPrismaContext,
  resetModelFactory,
} from "@agent/shared";
import { prisma as defaultPrisma } from "@agent/shared/db";
import { GenerationJobData } from "./queue.js";
import { Redis } from "ioredis";

const redis = new Redis({
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379"),
  maxRetriesPerRequest: null,
});

const LOCK_TTL_MS = 30000;

async function acquireLock(lockKey: string): Promise<string | null> {
  const token = `${Date.now()}-${Math.random()}`;
  const result = await redis.set(lockKey, token, "PX", LOCK_TTL_MS, "NX");
  if (result === "OK") {
    return token;
  }
  return null;
}

async function releaseLock(lockKey: string, token: string): Promise<void> {
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  await redis.eval(script, 1, lockKey, token);
}

// Prisma client 引用，可以被测试覆盖
let prisma: PrismaClient = defaultPrisma;

// 用于测试的 Prisma client 注入函数
export function setPrismaClient(client: PrismaClient) {
  prisma = client;
}

const redisConnection = {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379"),
};

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

// 创建主任务队列（用于恢复时检查任务状态）
const generationQueue = new Queue("tutorial-generation", {
  connection: redisConnection,
});

// 初始化全局 Prisma 上下文
export function initializeNodePrismaClients(customPrisma?: PrismaClient) {
  const client = customPrisma || prisma;
  setPrismaContext(client);
  // 重置 model factory，确保生产环境使用真实客户端
  // Skip reset when MOCK_LLM is set (e2e tests inject mock before worker starts)
  if (!process.env.MOCK_LLM) {
    resetModelFactory();
  }
  logger.info("Prisma context initialized for all nodes");
}

export async function restoreFromCheckpoint(generationId: string) {
  try {
    const checkpoint = await prisma.langGraphCheckpoint.findUnique({
      where: { threadId: generationId },
    });

    if (checkpoint) {
      const state = JSON.parse(checkpoint.state);
      logger.info(
        { generationId, checkpointState: Object.keys(state) },
        "Restored from checkpoint",
      );
      return state;
    }
  } catch (error) {
    logger.error(
      { err: error, generationId },
      "Failed to restore from checkpoint",
    );
  }
  return null;
}

/**
 * 一致性修复：当 generation 状态不在写作/验证/习题生成阶段时，
 * course/chapter 不应处于 GENERATING/VALIDATING 状态。
 * 这通常发生在 writerNode 中断后 checkpoint 回滚，但数据库状态未被清理的情况。
 */
export async function fixCourseGeneratingInconsistency(
  generationId: string,
  restoredStatus: GenerationStatus,
): Promise<void> {
  const generation = await prisma.tutorialGeneration.findUnique({
    where: { id: generationId },
    select: { courseId: true },
  });

  if (!generation?.courseId) return;

  // 只有在非写作/验证/习题生成阶段时才需要修复
  const writingStatuses: GenerationStatus[] = [
    GenerationStatus.WRITING,
    GenerationStatus.VALIDATING,
    GenerationStatus.GENERATING_EXERCISES,
  ];
  if (writingStatuses.includes(restoredStatus)) return;

  const course = await prisma.course.findUnique({
    where: { id: generation.courseId },
    select: { aiGenerationStatus: true },
  });

  if (
    course?.aiGenerationStatus === "GENERATING" ||
    course?.aiGenerationStatus === "VALIDATING"
  ) {
    logger.warn(
      { generationId, restoredStatus, courseStatus: course.aiGenerationStatus },
      "Inconsistency detected: checkpoint is not in writing phase but course is GENERATING/VALIDATING. Resetting course and chapters.",
    );
    await prisma.$transaction(async (tx) => {
      await tx.chapter.updateMany({
        where: { courseId: generation.courseId! },
        data: {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          aiGenerationStatus: "OUTLINE" as any,
          validationIssues: Prisma.JsonNull,
        },
      });
      await tx.course.update({
        where: { id: generation.courseId! },
        data: {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          aiGenerationStatus: "OUTLINE" as any,
        },
      });
    });
  }
}

export async function processJob(job: Job<GenerationJobData>) {
  const { generationId, topic, skillDescription } = job.data;
  logger.info(
    { generationId, topic, jobId: job.id },
    "Starting tutorial generation job",
  );

  // 首先检查 generation 记录是否存在
  const generation = await prisma.tutorialGeneration.findUnique({
    where: { id: generationId },
    select: { id: true, status: true, courseId: true },
  });

  if (!generation) {
    logger.warn(
      { generationId, jobId: job.id },
      "Generation record not found, skipping job (likely deleted)",
    );
    return;
  }

  const graph = createTracedTutorialGraph(prisma);

  // 尝试从 checkpoint 恢复状态
  const savedState = await restoreFromCheckpoint(generationId);

  // 如果没有保存的状态，则创建初始状态
  const initialState =
    savedState ||
    createInitialState(generationId, topic, '', skillDescription);

  try {
    if (!savedState) {
      // 没有 checkpoint 时不强制重置 status，避免把 WRITING/PLANNING 的任务踢回 RESEARCHING
      await prisma.tutorialGeneration.update({
        where: { id: generationId },
        data: {
          threadId: generationId,
        },
      });
      logger.info(
        { generationId, currentStatus: generation.status },
        "No checkpoint found, proceeding without state restoration",
      );
    } else {
      // 根据恢复的状态设置正确的 status
      const restoredStatus = determineStatusFromState(savedState);
      await prisma.tutorialGeneration.update({
        where: { id: generationId },
        data: {
          status: restoredStatus,
          threadId: generationId,
        },
      });
      logger.info(
        { generationId, status: restoredStatus },
        "Resumed job with status",
      );

      // 一致性修复：如果 checkpoint 显示不在写作阶段，但数据库中 course/chapter 已被标记为 GENERATING
      await fixCourseGeneratingInconsistency(generationId, restoredStatus);
    }

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: generationId },
      recursionLimit: 120, // 支持复杂教程：8章×10sections + 前置后置节点
    });

    // 根据结果更新 TutorialGeneration 状态
    const finalStatus = result.status || GenerationStatus.PENDING_REVIEW;

    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: finalStatus,
        currentChapterIndex: result.currentChapterIndex || 0,
        revisionAttempts: result.revisionAttempts || {},
        currentReviewStage: result.currentReviewStage || null,
        currentReviewId: result.pendingReviewId || null,
        errorMessage: null,
      },
    });

    logger.info(
      { generationId, finalStatus, jobId: job.id },
      "Tutorial generation completed, pending review",
    );
  } catch (error) {
    logger.error(
      { err: error, generationId, jobId: job.id },
      "Tutorial generation failed",
    );

    // 更新失败状态（记录可能被删除，忽略 P2025 错误）
    const errorMessage =
      error instanceof Error ? error.message : String(error);
    try {
      await prisma.$transaction(async (tx) => {
        const updated = await tx.tutorialGeneration.update({
          where: { id: generationId },
          data: {
            status: GenerationStatus.FAILED,
            errorMessage: errorMessage.slice(0, 2000),
          },
        });
        // 同时重置 course 的生成状态，避免前端 isCourseGenerating 仍为 true
        if (updated.courseId) {
          await tx.course.update({
            where: { id: updated.courseId },
            data: { aiGenerationStatus: "OUTLINE" as const },
          });
        }
      });
    } catch (dbError: unknown) {
      // P2025 = 记录未找到，可能是被用户删除了，忽略此错误
      if ((dbError as { code?: string })?.code === "P2025") {
        logger.info(
          { generationId },
          "Generation record not found for status update (likely deleted)",
        );
      } else {
        logger.error(
          { err: dbError, generationId },
          "Failed to update failed status",
        );
      }
    }

    throw error;
  }
}

function isValidStatus(value: unknown): value is GenerationStatus {
  return (
    typeof value === "string" &&
    Object.values(GenerationStatus).includes(value as GenerationStatus)
  );
}

// 根据恢复的状态确定当前应该是什么 status
// 优先级：channel_values.finalStatus > channel_values.status > state.finalStatus > state.status
// 因为 Prisma checkpointer 使用 LangGraph 格式，真实状态在 channel_values 中
export function determineStatusFromState(
  state: Record<string, unknown>,
): GenerationStatus {
  const channelValues = state.channel_values as
    | Record<string, unknown>
    | undefined;

  if (isValidStatus(channelValues?.finalStatus)) {
    return channelValues.finalStatus;
  }
  if (isValidStatus(channelValues?.status)) {
    return channelValues.status;
  }
  // 兼容旧的顶层状态格式
  if (isValidStatus(state.finalStatus)) {
    return state.finalStatus;
  }
  if (isValidStatus(state.status)) {
    return state.status;
  }
  return GenerationStatus.RESEARCHING;
}

// 正在处理的任务集合（用于幂等性检查）
const processingJobs = new Set<string>();

// 处理审核后继续执行的任务
export async function processResumeJob(
  job: Job<{ generationId: string; reviewId: string; action: string }>,
) {
  const { generationId, reviewId, action } = job.data;
  logger.info(
    { generationId, reviewId, action, jobId: job.id },
    "Resuming generation after human review",
  );

  // 首先检查 generation 记录是否存在，并获取 clarification 相关字段
  const generation = await prisma.tutorialGeneration.findUnique({
    where: { id: generationId },
    select: {
      id: true,
      status: true,
      clarificationAnswers: true,
      clarificationQuestions: true,
      proposedSchemes: true,
      selectedScheme: true,
      currentReviewStage: true,
    },
  });

  if (!generation) {
    logger.warn(
      { generationId, jobId: job.id },
      "Generation record not found, skipping resume job (likely deleted)",
    );
    return;
  }

  // 获取审核记录的 stage，用于恢复 currentReviewStage
  const review = await prisma.generationReview.findUnique({
    where: { id: reviewId },
    select: { stage: true },
  });

  const graph = createTracedTutorialGraph(prisma);

  try {
    // 从checkpoint恢复状态
    const savedState = await restoreFromCheckpoint(generationId);

    if (!savedState) {
      throw new Error(`No checkpoint found for generation ${generationId}`);
    }

    // 关键：从数据库获取最新的 clarification 数据更新到 checkpoint
    // checkpoint 保存的是旧状态（用户提交回答之前）
    if (savedState.channel_values) {
      savedState.channel_values.clarificationAnswers =
        generation.clarificationAnswers;
      savedState.channel_values.clarificationQuestions =
        generation.clarificationQuestions;
      savedState.channel_values.proposedSchemes = generation.proposedSchemes;
      savedState.channel_values.selectedScheme = generation.selectedScheme;
      // 关键：对于 FORCE_RESUME，需要从审核记录恢复 currentReviewStage
      // checkpoint 中的值可能是旧的（如 requirement clarification 阶段）
      if (review?.stage) {
        savedState.channel_values.currentReviewStage = review.stage;
      }
      // 关键：将 pendingReviewId 放入 channel_values，这样节点才能读取到
      savedState.channel_values.pendingReviewId = reviewId;

      logger.info(
        {
          generationId,
          hasAnswers: !!generation.clarificationAnswers,
          hasSchemes: !!generation.proposedSchemes,
          hasSelected: !!generation.selectedScheme,
          hasPendingReviewId: !!reviewId,
          currentReviewStage: savedState.channel_values.currentReviewStage,
        },
        "Updated checkpoint state from database",
      );
    }

    // 关键：将更新后的 checkpoint 保存回数据库
    // 确保包含 LangGraph 所需的所有字段
    const checkpointState = {
      ...savedState,
      channel_versions: savedState.channel_versions || {},
      versions_seen: savedState.versions_seen || {},
      pending_sends: savedState.pending_sends || [],
    };

    await prisma.langGraphCheckpoint.upsert({
      where: { threadId: generationId },
      create: {
        threadId: generationId,
        state: JSON.stringify(checkpointState),
      },
      update: {
        state: JSON.stringify(checkpointState),
        updatedAt: new Date(),
      },
    });

    // 一致性修复：processResumeJob 也需要检查和修复状态分叉
    const resumeRestoredStatus = savedState.channel_values
      ? determineStatusFromState(savedState)
      : generation.status;
    await fixCourseGeneratingInconsistency(generationId, resumeRestoredStatus);

    // 执行图：使用 Command 让 LangGraph 从 entry 节点开始执行
    // entry 节点会根据 checkpoint 中的状态决定路由
    logger.info(
      { generationId, checkpointKeys: Object.keys(savedState) },
      "Resuming graph with Command goto entry",
    );

    // 使用 Command(goto="humanReview") 显式指定从 humanReview 节点开始
    // 这样跳过 __start__ 节点的输入要求，直接从处理审核的节点开始
    const result = await graph.invoke(new Command({ goto: "humanReview" }), {
      configurable: {
        thread_id: generationId,
      },
      recursionLimit: 120,
    });

    // 更新最终状态
    // 注意：如果执行被 interrupt() 中断，result 可能只包含 __interrupt__ 而没有 status
    const finalStatus = result?.status || GenerationStatus.PENDING_REVIEW;

    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: finalStatus,
        currentChapterIndex: result?.currentChapterIndex || 0,
        revisionAttempts: result?.revisionAttempts || {},
        currentReviewStage: result?.currentReviewStage || null,
        currentReviewId: result?.pendingReviewId || null,
        errorMessage: null,
      },
    });

    logger.info(
      { generationId, finalStatus, jobId: job.id },
      "Generation resumed and completed",
    );
  } catch (error) {
    logger.error(
      { err: error, generationId, jobId: job.id },
      "Failed to resume generation",
    );

    // 更新失败状态（记录可能被删除，忽略 P2025 错误）
    const errorMessage =
      error instanceof Error ? error.message : String(error);
    try {
      await prisma.$transaction(async (tx) => {
        const updated = await tx.tutorialGeneration.update({
          where: { id: generationId },
          data: {
            status: GenerationStatus.FAILED,
            errorMessage: errorMessage.slice(0, 2000),
          },
        });
        // 同时重置 course 的生成状态，避免前端 isCourseGenerating 仍为 true
        if (updated.courseId) {
          await tx.course.update({
            where: { id: updated.courseId },
            data: { aiGenerationStatus: "OUTLINE" as const },
          });
        }
      });
    } catch (dbError: unknown) {
      if ((dbError as { code?: string })?.code === "P2025") {
        logger.info(
          { generationId },
          "Generation record not found for status update (likely deleted)",
        );
      } else {
        logger.error(
          { err: dbError, generationId },
          "Failed to update failed status",
        );
      }
    }

    throw error;
  }
}

type JobData =
  | GenerationJobData
  | { generationId: string; reviewId: string; action: string };

const worker = new Worker<JobData>(
  "tutorial-generation",
  async (job) => {
    const jobName = job.name;
    const generationId = (job.data as { generationId: string }).generationId;

    logger.info(
      { generationId, jobId: job.id, jobName },
      "Received job for processing",
    );

    // 幂等性检查：如果任务已经在处理中，跳过
    if (processingJobs.has(generationId)) {
      logger.warn(
        { generationId, jobId: job.id, jobName },
        "Job already being processed, skipping duplicate",
      );
      return;
    }

    processingJobs.add(generationId);

    try {
      // 根据任务类型选择处理方法
      if (jobName === "resume-generation") {
        const lockKey = `tutorial-generation:lock:${generationId}`;
        const token = await acquireLock(lockKey);
        if (!token) {
          logger.warn(
            { generationId, jobId: job.id, jobName },
            "Could not acquire lock for resume, skipping job",
          );
          return;
        }
        try {
          return await processResumeJob(
            job as Job<{
              generationId: string;
              reviewId: string;
              action: string;
            }>,
          );
        } finally {
          await releaseLock(lockKey, token);
        }
      }

      // 默认处理generate-tutorial任务
      let attempts = 0;
      let lastError: Error | undefined;

      const lockKey = `tutorial-generation:lock:${generationId}`;
      const token = await acquireLock(lockKey);
      if (!token) {
        logger.warn(
          { generationId, jobId: job.id, jobName },
          "Could not acquire lock, skipping job",
        );
        return;
      }

      try {
        while (attempts < MAX_RETRIES) {
          try {
            return await processJob(job as Job<GenerationJobData>);
          } catch (error) {
            attempts++;
            lastError = error as Error;

            if (attempts < MAX_RETRIES) {
              logger.warn(
                {
                  generationId: (job.data as GenerationJobData).generationId,
                  attempt: attempts,
                  jobId: job.id,
                },
                `Job failed, retrying in ${RETRY_DELAY_MS}ms...`,
              );
              await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
            }
          }
        }

        throw lastError;
      } finally {
        await releaseLock(lockKey, token);
      }
    } finally {
      processingJobs.delete(generationId);
    }
  },
  {
    connection: redisConnection,
    concurrency: parseInt(process.env.WORKER_CONCURRENCY || "2"),
    limiter: {
      max: 10,
      duration: 60000, // 每分钟最多10个任务
    },
    lockDuration: 120000, // 2分钟锁，给开发环境更多容忍时间
    maxStalledCount: 5, // 允许更多次 stall 重试
  },
);

// 事件监听
worker.on("completed", (job) => {
  logger.info(
    { jobId: job?.id, generationId: job?.data.generationId },
    "Job completed",
  );
});

worker.on("failed", (job, err) => {
  logger.error(
    {
      jobId: job?.id,
      generationId: job?.data.generationId,
      error: err,
      attempts: job?.attemptsMade,
    },
    "Job failed after all retries",
  );
});

worker.on("error", (err) => {
  logger.error({ error: err }, "Worker error");
});

// 健康检查
let isHealthy = true;

worker.on("ready", () => {
  logger.info("Worker is ready");
  isHealthy = true;
});

worker.on("closed", () => {
  logger.info("Worker connection closed");
  isHealthy = false;
});

// 优雅关闭
async function gracefulShutdown(signal: string) {
  logger.info(
    { signal },
    "Received shutdown signal, starting graceful shutdown...",
  );

  isHealthy = false;

  // 设置强制退出超时（10秒后强制退出）
  const forceExitTimeout = setTimeout(() => {
    logger.error("Shutdown timeout reached, forcing exit");
    process.exit(1);
  }, 10000);

  try {
    // 使用较短超时关闭 worker，避免等待长时间任务
    await worker.close(false);
    logger.info("Worker closed");

    await generationQueue.close();
    logger.info("Queue closed");

    await prisma.$disconnect();
    logger.info("Database disconnected");

    clearTimeout(forceExitTimeout);
    logger.info("Graceful shutdown completed");
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "Error during graceful shutdown");
    clearTimeout(forceExitTimeout);
    process.exit(1);
  }
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// 未捕获异常处理
process.on("uncaughtException", (error) => {
  logger.error({ err: error }, "Uncaught exception");
  gracefulShutdown("uncaughtException");
});

process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "Unhandled rejection");
});

// 启动时恢复未完成的任务
async function startWorker() {
  logger.info("Starting worker...");

  // 初始化各节点的 Prisma client
  initializeNodePrismaClients();

  // 从数据库恢复未完成的任务
  await restorePendingJobs();

  logger.info("Worker startup complete");
}

// 从数据库恢复未完成的任务
export async function restorePendingJobs() {
  try {
    // 查找所有进行中的任务（非终态）
    const pendingStatuses: GenerationStatus[] = [
      GenerationStatus.RESEARCHING,
      GenerationStatus.PLANNING,
      GenerationStatus.WRITING,
      GenerationStatus.VALIDATING,
    ];

    const pendingGenerations = await prisma.tutorialGeneration.findMany({
      where: {
        status: {
          in: pendingStatuses,
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    logger.info(
      { count: pendingGenerations.length, statuses: pendingStatuses },
      "Found pending generations to restore",
    );

    for (const generation of pendingGenerations) {
      try {
        // 检查是否已经在队列中
        const existingJob = await generationQueue.getJob(generation.id);
        if (existingJob) {
          logger.info(
            {
              generationId: generation.id,
              status: await existingJob.getState(),
            },
            "Job already exists in queue, skipping",
          );
          continue;
        }

        // 将任务重新添加到队列
        await generationQueue.add(
          "generate-tutorial",
          {
            generationId: generation.id,
            topic: generation.topic,
            skillDescription: generation.skillDescription,
          },
          {
            jobId: generation.id, // 使用generationId作为jobId，确保幂等性
          },
        );

        logger.info(
          { generationId: generation.id, status: generation.status },
          "Restored pending generation to queue",
        );
      } catch (error) {
        logger.error(
          { err: error, generationId: generation.id },
          "Failed to restore generation",
        );
      }
    }

    logger.info("Pending jobs restore complete");
  } catch (error) {
    logger.error({ err: error }, "Failed to restore pending jobs");
  }
}

startWorker();

// 健康检查端点（如果启用 HTTP 健康检查）
if (process.env.HEALTH_CHECK_PORT) {
  const http = await import("http");
  const healthServer = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(isHealthy ? 200 : 503, {
        "Content-Type": "application/json",
      });
      res.end(
        JSON.stringify({
          status: isHealthy ? "healthy" : "unhealthy",
          timestamp: new Date().toISOString(),
        }),
      );
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  healthServer.listen(parseInt(process.env.HEALTH_CHECK_PORT), () => {
    logger.info(
      `Health check server listening on port ${process.env.HEALTH_CHECK_PORT}`,
    );
  });
}

logger.info("Tutorial generation worker started");
