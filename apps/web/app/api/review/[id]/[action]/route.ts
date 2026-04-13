import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, ReviewAction } from '@prisma/client';
import { Queue } from 'bullmq';
import { assertNotGenerating } from '@/lib/generation-guard';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; action: string }> }
) {
  try {
    const { id, action: urlAction } = await context.params;
    const body = await request.json().catch(() => ({}));

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { course: true },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    // 新的审核流程 - 支持多阶段审核
    if (urlAction === 'submit-review') {
      return handleSubmitReview(id, body);
    }

    // 向后兼容：原有的最终审核逻辑
    switch (urlAction) {
      case 'approve': {
        return handleFinalApprove(generation, body);
      }

      case 'reject': {
        return handleFinalReject(generation, body);
      }

      case 'revise': {
        return handleRevise(generation, body);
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
 * 处理审核提交（新的多阶段审核）
 */
interface SubmitReviewBody {
  reviewId: string;
  action: string;
  comment?: string;
  reviewerId?: string;
}

async function handleSubmitReview(generationId: string, body: SubmitReviewBody) {
  const { reviewId, action, comment, reviewerId = 'system' } = body;

  if (!reviewId || !action) {
    return NextResponse.json(
      { error: 'Missing required fields: reviewId, action' },
      { status: 400 }
    );
  }

  if (!['APPROVE', 'REJECT', 'REGENERATE'].includes(action)) {
    return NextResponse.json(
      { error: 'Invalid action. Must be APPROVE, REJECT, or REGENERATE' },
      { status: 400 }
    );
  }

  // 检查课程是否正在生成中
  const generatingError = await assertNotGenerating({ generationId });
  if (generatingError) return generatingError;

  // 获取审核记录
  const review = await prisma.generationReview.findUnique({
    where: { id: reviewId },
  });

  if (!review) {
    return NextResponse.json({ error: 'Review record not found' }, { status: 404 });
  }

  if (review.action) {
    return NextResponse.json(
      { error: 'Review already processed', action: review.action },
      { status: 400 }
    );
  }

  // 更新审核记录
  await prisma.generationReview.update({
    where: { id: reviewId },
    data: {
      action: action as ReviewAction,
      comment: comment || null,
      reviewedBy: reviewerId,
      reviewedAt: new Date(),
    },
  });

  // 触发工作流继续执行
  await generationQueue.add(
    'resume-generation',
    {
      generationId,
      reviewId,
      action,
    },
    {
      jobId: `${generationId}-resume-${Date.now()}`,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 5000,
      },
    }
  );

  return NextResponse.json({
    success: true,
    message: `Review ${action.toLowerCase()}d successfully`,
    reviewId,
    action,
  });
}

/**
 * 处理最终通过（向后兼容）
 */
interface GenerationWithCourse {
  id: string;
  status: GenerationStatus;
  course: { id: string } | null;
}

interface ReviewBody {
  reviewerId?: string;
}

async function handleFinalApprove(generation: GenerationWithCourse, body: ReviewBody) {
  if (generation.status !== GenerationStatus.PENDING_REVIEW) {
    return NextResponse.json(
      { error: 'Generation is not pending review', currentStatus: generation.status },
      { status: 400 }
    );
  }

  if (!generation.course) {
    return NextResponse.json({ error: 'Associated course not found' }, { status: 404 });
  }

  const generatingError = await assertNotGenerating({ courseId: generation.course.id });
  if (generatingError) return generatingError;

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
      where: { id: generation.id },
      data: {
        status: GenerationStatus.APPROVED,
        reviewedAt: new Date(),
        reviewedBy: body.reviewerId || 'system',
      },
    });
  });

  return NextResponse.json({ success: true });
}

/**
 * 处理最终拒绝（向后兼容）
 */
async function handleFinalReject(generation: GenerationWithCourse, body: ReviewBody & { reason?: string }) {
  if (generation.course) {
    const generatingError = await assertNotGenerating({ courseId: generation.course.id });
    if (generatingError) return generatingError;
    await prisma.course.delete({
      where: { id: generation.course.id },
    });
  }

  const updated = await prisma.tutorialGeneration.update({
    where: { id: generation.id },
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

/**
 * 处理重新生成（向后兼容）
 */
async function handleRevise(generation: GenerationWithCourse, body: ReviewBody & { restartFrom?: GenerationStatus; feedback?: string }) {
  const restartFrom = body.restartFrom || GenerationStatus.RESEARCHING;

  if (generation.course) {
    const generatingError = await assertNotGenerating({ courseId: generation.course.id });
    if (generatingError) return generatingError;
  }

  // 检查是否有正在处理的任务，防止重复提交
  const existingJob = await generationQueue.getJob(generation.id);
  if (existingJob) {
    const state = await existingJob.getState();
    if (state === 'active') {
      return NextResponse.json(
        { error: '任务正在处理中，请等待完成后再重新生成', currentStatus: state },
        { status: 409 }
      );
    }
    if (['waiting', 'delayed', 'paused'].includes(state)) {
      await existingJob.remove();
    }
  }

  // 根据 restartFrom 决定清理哪些数据
  await cleanupDataByRestartPoint(generation.id, restartFrom);

  // 删除 checkpoint，让 LangGraph 从初始状态开始
  await prisma.langGraphCheckpoint.deleteMany({
    where: { threadId: generation.id },
  });

  const updated = await prisma.tutorialGeneration.update({
    where: { id: generation.id },
    data: {
      status: restartFrom,
      reviewedAt: new Date(),
      reviewedBy: body.reviewerId || 'system',
      reviewComment: body.feedback,
      courseId: null,
      currentChapterIndex: 0,
      // 重置审核状态
      currentReviewStage: null,
      currentReviewId: null,
      researchApproved: false,
      outlineApproved: false,
      chaptersApproved: false,
      exercisesApproved: false,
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

/**
 * 根据重新开始点清理数据
 */
async function cleanupDataByRestartPoint(
  generationId: string,
  restartFrom: GenerationStatus
): Promise<void> {
  console.log(`Cleaning up data for generation ${generationId}, restart from: ${restartFrom}`);

  switch (restartFrom) {
    case GenerationStatus.RESEARCHING:
      await prisma.searchResult.deleteMany({
        where: { generationId },
      });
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

    case GenerationStatus.PLANNING:
      const genWithCourse = await prisma.tutorialGeneration.findUnique({
        where: { id: generationId },
        include: { course: true },
      });
      if (genWithCourse?.course) {
        await prisma.section.deleteMany({
          where: { chapter: { courseId: genWithCourse.course.id } },
        });
        await prisma.chapter.deleteMany({
          where: { courseId: genWithCourse.course.id },
        });
      }
      break;

    case GenerationStatus.WRITING:
      await prisma.chapter.updateMany({
        where: { generationId },
        data: {
          content: '',
          aiGenerationStatus: 'OUTLINE',
        },
      });
      await prisma.section.deleteMany({
        where: { chapter: { generationId } },
      });
      break;

    case GenerationStatus.VALIDATING:
      // 保留所有内容，仅重新验证
      break;

    default:
      console.warn(`Unknown restart point: ${restartFrom}, defaulting to RESEARCHING`);
  }
}
