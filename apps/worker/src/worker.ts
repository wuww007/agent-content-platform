import { Worker, Job } from 'bullmq';
import { GenerationStatus, Prisma } from '@prisma/client';
import { prisma, createTutorialGraph, createInitialState, logger } from '@agent/shared';
import { GenerationJobData } from './queue.js';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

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

async function processJob(job: Job<GenerationJobData>) {
  const { generationId, topic, targetAudience } = job.data;
  logger.info({ generationId, topic, jobId: job.id }, 'Starting tutorial generation job');

  const graph = createTutorialGraph(prisma);
  const initialState = createInitialState(topic, targetAudience);

  try {
    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: GenerationStatus.RESEARCHING,
        threadId: generationId,
      },
    });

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
        const chapterSlug = `chapter-${chapter.order}`;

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
    logger.error({ error, generationId, jobId: job.id }, 'Tutorial generation failed');

    // 更新失败状态
    try {
      await prisma.tutorialGeneration.update({
        where: { id: generationId },
        data: {
          status: GenerationStatus.FAILED,
        },
      });
    } catch (dbError) {
      logger.error({ error: dbError, generationId }, 'Failed to update failed status');
    }

    throw error;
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
    await prisma.$disconnect();
    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error({ error }, 'Error during graceful shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// 未捕获异常处理
process.on('uncaughtException', (error) => {
  logger.error({ error }, 'Uncaught exception');
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled rejection');
});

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
