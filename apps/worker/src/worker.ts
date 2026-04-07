import { Worker, Job, Queue } from 'bullmq';
import { GenerationStatus } from '@prisma/client';
import {
  createTutorialGraph,
  createInitialState,
  logger,
  setResearchPrisma,
  setPlannerPrisma,
  setWriterPrisma,
  setValidatorPrisma,
  setHumanReviewPrisma,
} from '@agent/shared';
import { prisma } from '@agent/shared/db';
import { GenerationJobData } from './queue.js';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

// 创建主任务队列（用于恢复时检查任务状态）
const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

// 初始化各节点的 Prisma client
function initializeNodePrismaClients() {
  setResearchPrisma(prisma);
  setPlannerPrisma(prisma);
  setWriterPrisma(prisma);
  setValidatorPrisma(prisma);
  setHumanReviewPrisma(prisma);
  logger.info('Prisma clients initialized for all nodes');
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
  const initialState = savedState || createInitialState(generationId, topic, targetAudience);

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

    // 根据结果更新 TutorialGeneration 状态
    const finalStatus = result.status || GenerationStatus.PENDING_REVIEW;

    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: finalStatus,
        currentChapterIndex: result.currentChapterIndex || 0,
        revisionAttempts: result.revisionAttempts || {},
      },
    });

    logger.info(
      { generationId, finalStatus, jobId: job.id },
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
  if (state.status) {
    return state.status as GenerationStatus;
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

      if (!checkpoint) {
        // 没有 checkpoint 但需要标记为 FAILED
        logger.warn(
          { generationId: job.id, status: job.status },
          'Pending job has no checkpoint, marking as failed'
        );
        await prisma.tutorialGeneration.update({
          where: { id: job.id },
          data: { status: GenerationStatus.FAILED },
        });
        continue;
      }

      // 检查原队列中是否已存在该任务
      const existingJob = await generationQueue.getJob(job.id);
      if (existingJob) {
        const state = await existingJob.getState();
        // 如果任务已经在队列中（waiting, active, delayed），跳过恢复
        if (['waiting', 'active', 'delayed'].includes(state)) {
          logger.info(
            { generationId: job.id, state },
            'Job already exists in queue, skipping resume'
          );
          continue;
        }
        // 如果是 stalled/failed/completed 等状态，先移除旧任务
        logger.info(
          { generationId: job.id, state },
          'Removing old job before resume'
        );
        await existingJob.remove();
      }

      logger.info(
        { generationId: job.id, status: job.status, topic: job.topic },
        'Resuming pending job'
      );

      // 使用相同的 jobId 加入原队列
      await generationQueue.add(
        'generate-tutorial',
        {
          generationId: job.id,
          topic: job.topic,
          targetAudience: job.targetAudience,
          isResume: true,
        },
        {
          jobId: job.id,
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 5000,
          },
        }
      );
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

// 优雅关闭
async function gracefulShutdown(signal: string) {
  logger.info({ signal }, 'Received shutdown signal, starting graceful shutdown...');

  isHealthy = false;

  try {
    await worker.close();
    await generationQueue.close();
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

  // 初始化各节点的 Prisma client
  initializeNodePrismaClients();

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
