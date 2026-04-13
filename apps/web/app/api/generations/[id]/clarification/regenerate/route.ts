import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { Prisma, ReviewStage } from '@prisma/client';
import { Queue } from 'bullmq';
import { assertNotGenerating } from '@/lib/generation-guard';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

const MAX_REGENERATIONS = 3;

/**
 * POST /api/generations/:id/clarification/regenerate
 * 重新生成教程方案
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { reviews: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    if (generation.currentReviewStage !== ReviewStage.REQUIREMENT_CLARIFICATION) {
      return NextResponse.json(
        { error: 'Not in clarification stage' },
        { status: 400 }
      );
    }

    const generatingError = await assertNotGenerating({ courseId: generation.courseId });
    if (generatingError) return generatingError;

    // 检查重新生成次数
    const currentAttempts = generation.clarificationAttempts || 0;
    if (currentAttempts >= MAX_REGENERATIONS) {
      return NextResponse.json(
        {
          error: 'Max regeneration attempts reached',
          maxAttempts: MAX_REGENERATIONS,
        },
        { status: 400 }
      );
    }

    const currentReview = generation.reviews[0];
    if (!currentReview) {
      return NextResponse.json({ error: 'No active review found' }, { status: 400 });
    }

    // 清除已生成的方案
    await prisma.tutorialGeneration.update({
      where: { id },
      data: {
        proposedSchemes: undefined,
      },
    });

    // 更新审核记录为 REGENERATE
    const reviewDataUpdate: Prisma.InputJsonValue = {
      ...((currentReview.reviewData as Record<string, unknown>) || {}),
      clarificationAction: 'REGENERATE_SCHEMES',
    };
    await prisma.generationReview.update({
      where: { id: currentReview.id },
      data: {
        action: 'REGENERATE',
        reviewData: reviewDataUpdate,
      },
    });

    // 触发 workflow 继续
    await generationQueue.add(
      'resume-generation',
      {
        generationId: id,
        reviewId: currentReview.id,
        action: 'REGENERATE',
      },
      {
        jobId: `${id}-resume-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      }
    );

    return NextResponse.json({
      success: true,
      message: 'Regenerating schemes',
      remainingAttempts: MAX_REGENERATIONS - currentAttempts - 1,
    });
  } catch (error) {
    console.error('Failed to regenerate schemes:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
