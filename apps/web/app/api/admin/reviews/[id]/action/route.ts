import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { ReviewAction, ReviewStage, GenerationStatus } from '@prisma/client';
import { Queue } from 'bullmq';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const { action, comment, reviewerId = 'system' } = body;

    if (!action || !['APPROVE', 'REJECT', 'REGENERATE'].includes(action)) {
      return NextResponse.json(
        { error: 'Invalid or missing action. Must be APPROVE, REJECT, or REGENERATE' },
        { status: 400 }
      );
    }

    // 获取审核记录
    const review = await prisma.generationReview.findUnique({
      where: { id },
      include: {
        generation: true,
      },
    });

    if (!review) {
      return NextResponse.json({ error: 'Review record not found' }, { status: 404 });
    }

    if (review.action) {
      return NextResponse.json(
        { error: 'Review already processed', currentAction: review.action },
        { status: 400 }
      );
    }

    // 更新审核记录
    await prisma.generationReview.update({
      where: { id },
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
        generationId: review.generationId,
        reviewId: id,
        action,
      },
      {
        jobId: `${review.generationId}-resume-${Date.now()}`,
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
      reviewId: id,
      action,
      stage: review.stage,
    });
  } catch (error) {
    console.error('Review action failed:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
