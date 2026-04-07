import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, PrismaClient } from '@prisma/client';
import { Queue } from 'bullmq';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; action: string }> }
) {
  try {
    const { id, action } = await params;
    const body = await request.json().catch(() => ({}));

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { course: true },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    switch (action) {
      case 'approve': {
        if (generation.status !== GenerationStatus.PENDING_REVIEW) {
          return NextResponse.json(
            { error: 'Generation is not pending review', currentStatus: generation.status },
            { status: 400 }
          );
        }

        if (!generation.course) {
          return NextResponse.json({ error: 'Associated course not found' }, { status: 404 });
        }

        await prisma.$transaction(async (tx) => {
          await tx.chapter.updateMany({
            where: { courseId: generation.course!.id },
            data: { isPublished: true },
          });

          await tx.course.update({
            where: { id: generation.course!.id },
            data: { isPublished: true },
          });

          await tx.tutorialGeneration.update({
            where: { id },
            data: {
              status: GenerationStatus.APPROVED,
              reviewedAt: new Date(),
              reviewedBy: body.reviewerId || 'system',
            },
          });
        });

        return NextResponse.json({ success: true });
      }

      case 'reject': {
        if (generation.course) {
          await prisma.course.delete({
            where: { id: generation.course.id },
          });
        }

        const updated = await prisma.tutorialGeneration.update({
          where: { id },
          data: {
            status: GenerationStatus.REJECTED,
            reviewedAt: new Date(),
            reviewedBy: body.reviewerId || 'system',
            reviewComment: body.reason,
            courseId: null,
          },
        });

        return NextResponse.json({ success: true, generation: updated });
      }

      case 'revise': {
        const restartFrom = body.restartFrom as GenerationStatus || GenerationStatus.RESEARCHING;

        // 检查是否有正在处理的任务，防止重复提交
        const existingJob = await generationQueue.getJob(id);
        if (existingJob) {
          const state = await existingJob.getState();
          // 如果任务正在活跃处理中，拒绝重新生成请求
          if (state === 'active') {
            return NextResponse.json(
              { error: '任务正在处理中，请等待完成后再重新生成', currentStatus: state },
              { status: 409 }
            );
          }
          // 如果任务在等待或延迟状态，先移除它
          if (['waiting', 'delayed', 'paused'].includes(state)) {
            await existingJob.remove();
          }
          // completed/failed 状态的任务可以继续重新生成
        }

        // 根据 restartFrom 决定清理哪些数据
        await cleanupDataByRestartPoint(prisma, id, restartFrom);

        // 删除 checkpoint，让 LangGraph 从初始状态开始
        await prisma.langGraphCheckpoint.deleteMany({
          where: { threadId: id },
        });

        const updated = await prisma.tutorialGeneration.update({
          where: { id },
          data: {
            status: restartFrom,
            reviewedAt: new Date(),
            reviewedBy: body.reviewerId || 'system',
            reviewComment: body.feedback,
            courseId: null,
            currentChapterIndex: 0,
          },
        });

        // 将任务重新添加到队列
        await generationQueue.add(
          'generate-tutorial',
          {
            generationId: updated.id,
            topic: updated.topic,
            targetAudience: updated.targetAudience,
          },
          {
            jobId: updated.id,
            attempts: 3,
            backoff: {
              type: 'exponential',
              delay: 5000,
            },
          }
        );

        return NextResponse.json({ success: true, generation: updated });
      }

      default:
        return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    }
  } catch (error) {
    console.error('Review action failed:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * 根据重新开始点清理数据
 * @param prisma PrismaClient
 * @param generationId 生成任务ID
 * @param restartFrom 从哪个步骤开始
 */
async function cleanupDataByRestartPoint(
  prisma: PrismaClient,
  generationId: string,
  restartFrom: GenerationStatus
): Promise<void> {
  console.log(`Cleaning up data for generation ${generationId}, restart from: ${restartFrom}`);

  switch (restartFrom) {
    case GenerationStatus.RESEARCHING:
      // 全新开始：删除所有相关数据
      await prisma.searchResult.deleteMany({
        where: { generationId },
      });
      // Course 和 chapters 会在 revise case 中删除（通过 generation.course 判断）
      break;

    case GenerationStatus.PLANNING:
      // 从规划开始：保留搜索结果，删除课程和章节（如果存在）
      // plannerNode 会检查是否已有 course，有则跳过，所以不需要特别处理
      // 但如果之前的 course 有数据，可能需要删除
      const generation = await prisma.tutorialGeneration.findUnique({
        where: { id: generationId },
        include: { course: true },
      });
      if (generation?.course) {
        await prisma.course.delete({
          where: { id: generation.course.id },
        });
      }
      break;

    case GenerationStatus.WRITING:
      // 从写作开始：保留搜索结果和大纲，清空章节内容
      // writerNode 会检查章节是否已有内容，有则跳过
      // 但为了重新写作，需要清空内容
      await prisma.chapter.updateMany({
        where: { generationId },
        data: {
          content: '',
          aiGenerationStatus: 'OUTLINE',
        },
      });
      break;

    case GenerationStatus.VALIDATING:
      // 从验证开始：保留所有内容
      // validatorNode 会重新验证所有章节
      break;

    default:
      console.warn(`Unknown restart point: ${restartFrom}, defaulting to RESEARCHING`);
  }
}
