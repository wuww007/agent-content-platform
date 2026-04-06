import { Worker } from 'bullmq';
import { GenerationStatus, Prisma } from '@prisma/client';
import { prisma, createTutorialGraph, createInitialState, logger } from '@agent/shared';
import { GenerationJobData } from './queue.js';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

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

const worker = new Worker<GenerationJobData>(
  'tutorial-generation',
  async (job) => {
    const { generationId, topic, targetAudience } = job.data;
    logger.info({ generationId, topic }, 'Starting tutorial generation job');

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
        { generationId, finalStatus, courseId: courseAndChapters.id },
        'Tutorial generation completed, pending review'
      );
    } catch (error) {
      logger.error({ error, generationId }, 'Tutorial generation failed');

      await prisma.tutorialGeneration.update({
        where: { id: generationId },
        data: {
          status: GenerationStatus.FAILED,
        },
      });

      throw error;
    }
  },
  { connection: redisConnection }
);

worker.on('completed', (job) => {
  logger.info({ jobId: job.id }, 'Job completed');
});

worker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, error: err }, 'Job failed');
});

logger.info('Tutorial generation worker started');
