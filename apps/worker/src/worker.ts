import { Worker, Job, Queue } from 'bullmq';
import { GenerationStatus, Prisma } from '@prisma/client';
import { prisma, createTutorialGraph, createInitialState, logger } from '@agent/shared';
import { GenerationJobData } from './queue.js';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

// 创建恢复队列用于处理重启后的任务
const resumeQueue = new Queue('tutorial-generation-resume', {
  connection: redisConnection,
});

async function updateStatus(
  generationId: string,
  status: GenerationStatus,
  metadata?: Record<string, unknown>
) {
  await prisma.tutorialGeneration.update({
    where: { id: generationId },
    data: {
      status,
      langGraphState: metadata ? (metadata as unknown as Prisma.InputJsonValue) : undefined,
    },
  });
  logger.info({ generationId, status }, `Status updated to ${status}`);
}

async function restoreFromCheckpoint(generationId: string) {
  try {
    const checkpoint = await prisma.langGraphCheckpoint.findUnique({
      where: { threadId: generationId },
    });

    if (checkpoint) {
      const state = JSON.parse(checkpoint.state);
      logger.info({ generationId, checkpointState: Object.keys(state) }, 'Restored from checkpoint');
      return state;
    }
  } catch (error) {
    logger.error({ err: error, generationId }, 'Failed to restore from checkpoint');
  }
  return null;
}

async function processJob(job: Job<GenerationJobData>) {
  const { generationId, topic, targetAudience } = job.data;
  logger.info({ generationId, topic, jobId: job.id }, 'Starting tutorial generation job');

  const graph = createTutorialGraph(prisma);

  // 尝试从 checkpoint 恢复状态
  const savedState = await restoreFromCheckpoint(generationId);

  // 如果没有保存的状态，则创建初始状态
  const initialState = savedState || createInitialState(topic, targetAudience);

  // 如果恢复了状态，确保状态中有 generationId
  if (savedState && !savedState.generationId) {
    savedState.generationId = generationId;
  }

  try {
    // 只有在没有保存状态时才更新为 RESEARCHING
    if (!savedState) {
      await prisma.tutorialGeneration.update({
        where: { id: generationId },
        data: {
          status: GenerationStatus.RESEARCHING,
          threadId: generationId,
        },
      });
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
      logger.info({ generationId, status: restoredStatus }, 'Resumed job with status');
    }

    const result = await graph.invoke(initialState, {
      configurable: { thread_id: generationId },
    });

    // Update status based on progress
    if (result.searchResults?.length > 0 && result.outline?.length === 0) {
      await updateStatus(generationId, GenerationStatus.RESEARCHING, { searchResultCount: result.searchResults.length });
    }
    if (result.outline?.length > 0 && result.chapters?.length === 0) {
      await updateStatus(generationId, GenerationStatus.WRITING, { chapterCount: result.outline.length });
    }
    if (result.chapters?.length > 0) {
      const progress = {
        chaptersCompleted: result.chapters.length,
        totalChapters: result.outline?.length || result.chapters.length,
      };
      await updateStatus(generationId, GenerationStatus.WRITING, progress);
    }

    // 创建课程和章节（未发布状态），等待人工审核
    const slug = topic.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

    const courseAndChapters = await prisma.$transaction(async (tx) => {
      // 1. 创建未发布的课程
      const course = await tx.course.create({
        data: {
          slug: `${slug}-${generationId.slice(0, 8)}`,
          title: topic,
          description: `AI生成的课程: ${topic}`,
          isPublished: false,
          order: 0,
        },
      });

      // 2. 创建章节（包含AI生成字段）
      for (const chapter of result.chapters) {
        const chapterSlug = `chapter-${chapter.order}-${Date.now().toString(36)}`;

        await tx.chapter.create({
          data: {
            courseId: course.id,
            slug: chapterSlug,
            title: chapter.title,
            description: '',
            content: chapter.content,
            difficulty: 'intermediate',
            estimatedTime: 15,
            order: chapter.order,
            isPublished: false,
            // AI生成相关字段
            generationId,
            originalContent: chapter.content,
            codeBlocks: chapter.codeBlocks as unknown as Prisma.InputJsonValue,
            aiGenerationStatus: 'READY',
          },
        });
      }

      // 3. 关联 course 到 generation
      await tx.tutorialGeneration.update({
        where: { id: generationId },
        data: { courseId: course.id },
      });

      return course;
    });

    const finalStatus = GenerationStatus.PENDING_REVIEW;

    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: finalStatus,
        langGraphState: result as unknown as Prisma.InputJsonValue,
      },
    });

    logger.info(
      { generationId, finalStatus, courseId: courseAndChapters.id, jobId: job.id },
      'Tutorial generation completed, pending review'
    );
  } catch (error) {
    logger.error({ err: error, generationId, jobId: job.id }, 'Tutorial generation failed');

    // 更新失败状态
    try {
      await prisma.tutorialGeneration.update({
        where: { id: generationId },
        data: {
          status: GenerationStatus.FAILED,
        },
      });
    } catch (dbError) {
      logger.error({ err: dbError, generationId }, 'Failed to update failed status');
    }

    throw error;
  }
}

// 根据恢复的状态确定当前应该是什么 status
function determineStatusFromState(state: Record<string, unknown>): GenerationStatus {
  if (state.finalStatus) {
    return state.finalStatus as GenerationStatus;
  }
  if (state.chapters && Array.isArray(state.chapters) && state.chapters.length > 0) {
    if (state.validationReports && Array.isArray(state.validationReports)) {
      return GenerationStatus.VALIDATING;
    }
    return GenerationStatus.WRITING;
  }
  if (state.outline && Array.isArray(state.outline) && (state.outline as unknown[]).length > 0) {
    return GenerationStatus.WRITING;
  }
  if (state.searchResults && Array.isArray(state.searchResults) && (state.searchResults as unknown[]).length > 0) {
    return GenerationStatus.RESEARCHING;
  }
  return GenerationStatus.RESEARCHING;
}

// 恢复未完成的任务
async function resumePendingJobs() {
  try {
    const pendingJobs = await prisma.tutorialGeneration.findMany({
      where: {
        status: {
          in: [
            GenerationStatus.RESEARCHING,
            GenerationStatus.PLANNING,
            GenerationStatus.WRITING,
            GenerationStatus.VALIDATING,
          ],
        },
      },
    });

    logger.info({ count: pendingJobs.length }, 'Found pending jobs to resume');

    for (const job of pendingJobs) {
      // 检查是否有对应的 checkpoint
      const checkpoint = await prisma.langGraphCheckpoint.findUnique({
        where: { threadId: job.id },
      });

      if (checkpoint) {
        logger.info(
          { generationId: job.id, status: job.status, topic: job.topic },
          'Resuming pending job'
        );

        // 将任务重新加入队列
        await resumeQueue.add(
          'resume-generation',
          {
            generationId: job.id,
            topic: job.topic,
            targetAudience: job.targetAudience,
            isResume: true, // 标记为恢复任务
          },
          {
            jobId: `resume-${job.id}`, // 使用固定的 jobId 避免重复
            attempts: 3,
            backoff: {
              type: 'exponential',
              delay: 5000,
            },
          }
        );
      } else {
        // 没有 checkpoint 但需要标记为 FAILED
        logger.warn(
          { generationId: job.id, status: job.status },
          'Pending job has no checkpoint, marking as failed'
        );
        await prisma.tutorialGeneration.update({
          where: { id: job.id },
          data: { status: GenerationStatus.FAILED },
        });
      }
    }
  } catch (error) {
    logger.error({ err: error }, 'Failed to resume pending jobs');
  }
}

const worker = new Worker<GenerationJobData>(
  'tutorial-generation',
  async (job) => {
    let attempts = 0;
    let lastError: Error | undefined;

    while (attempts < MAX_RETRIES) {
      try {
        return await processJob(job);
      } catch (error) {
        attempts++;
        lastError = error as Error;

        if (attempts < MAX_RETRIES) {
          logger.warn(
            { generationId: job.data.generationId, attempt: attempts, jobId: job.id },
            `Job failed, retrying in ${RETRY_DELAY_MS}ms...`
          );
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
        }
      }
    }

    throw lastError;
  },
  {
    connection: redisConnection,
    concurrency: parseInt(process.env.WORKER_CONCURRENCY || '2'),
    limiter: {
      max: 10,
      duration: 60000, // 每分钟最多10个任务
    },
    lockDuration: 120000, // 2分钟锁，给开发环境更多容忍时间
    maxStalledCount: 5, // 允许更多次 stall 重试
  }
);

// 恢复队列的 worker
const resumeWorker = new Worker<GenerationJobData>(
  'tutorial-generation-resume',
  async (job) => {
    // 恢复任务使用相同的处理逻辑
    return await processJob(job);
  },
  {
    connection: redisConnection,
    concurrency: parseInt(process.env.WORKER_CONCURRENCY || '2'),
    limiter: {
      max: 10,
      duration: 60000,
    },
    lockDuration: 120000,
    maxStalledCount: 5,
  }
);

// 事件监听
worker.on('completed', (job) => {
  logger.info({ jobId: job?.id, generationId: job?.data.generationId }, 'Job completed');
});

worker.on('failed', (job, err) => {
  logger.error({
    jobId: job?.id,
    generationId: job?.data.generationId,
    error: err,
    attempts: job?.attemptsMade
  }, 'Job failed after all retries');
});

worker.on('error', (err) => {
  logger.error({ error: err }, 'Worker error');
});

// 恢复队列的事件监听
resumeWorker.on('completed', (job) => {
  logger.info({ jobId: job?.id, generationId: job?.data.generationId }, 'Resumed job completed');
});

resumeWorker.on('failed', (job, err) => {
  logger.error({
    jobId: job?.id,
    generationId: job?.data.generationId,
    error: err,
  }, 'Resumed job failed');
});

// 健康检查
let isHealthy = true;

worker.on('ready', () => {
  logger.info('Worker is ready');
  isHealthy = true;
});

worker.on('closed', () => {
  logger.info('Worker connection closed');
  isHealthy = false;
});

resumeWorker.on('ready', () => {
  logger.info('Resume worker is ready');
});

// 优雅关闭
async function gracefulShutdown(signal: string) {
  logger.info({ signal }, 'Received shutdown signal, starting graceful shutdown...');

  isHealthy = false;

  try {
    await worker.close();
    await resumeWorker.close();
    await resumeQueue.close();
    await prisma.$disconnect();
    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, 'Error during graceful shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// 未捕获异常处理
process.on('uncaughtException', (error) => {
  logger.error({ err: error }, 'Uncaught exception');
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled rejection');
});

// 启动时恢复未完成的任务
async function startWorker() {
  logger.info('Starting worker and checking for pending jobs...');
  await resumePendingJobs();
  logger.info('Worker startup complete');
}

startWorker();

// 健康检查端点（如果启用 HTTP 健康检查）
if (process.env.HEALTH_CHECK_PORT) {
  const http = await import('http');
  const healthServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(isHealthy ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: isHealthy ? 'healthy' : 'unhealthy',
        timestamp: new Date().toISOString(),
      }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  healthServer.listen(parseInt(process.env.HEALTH_CHECK_PORT), () => {
    logger.info(`Health check server listening on port ${process.env.HEALTH_CHECK_PORT}`);
  });
}

logger.info('Tutorial generation worker started');
