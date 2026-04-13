import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import { Queue } from 'bullmq';
import { assertNotGenerating } from '@/lib/generation-guard';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

/**
 * GET /api/generations/:id/clarification
 * 获取当前澄清状态
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      select: {
        status: true,
        currentReviewStage: true,
        clarificationQuestions: true,
        clarificationAnswers: true,
        proposedSchemes: true,
        selectedScheme: true,
        clarificationAttempts: true,
        skillDescription: true,
        targetAudience: true,
      },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    // 确定当前阶段
    let stage: 'questions' | 'schemes' | 'completed' = 'completed';
    if (!generation.clarificationQuestions) {
      stage = 'questions';
    } else if (!generation.clarificationAnswers) {
      stage = 'questions';
    } else if (!generation.proposedSchemes) {
      stage = 'schemes';
    } else if (!generation.selectedScheme) {
      stage = 'schemes';
    }

    return NextResponse.json({
      stage,
      questions: generation.clarificationQuestions,
      answers: generation.clarificationAnswers,
      schemes: generation.proposedSchemes,
      selectedScheme: generation.selectedScheme,
      skillDescription: generation.skillDescription,
      targetAudience: generation.targetAudience,
      clarificationAttempts: generation.clarificationAttempts,
    });
  } catch (error) {
    console.error('Failed to get clarification status:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/generations/:id/clarification
 * 提交澄清回答或跳过
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const { answers, skip } = body;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { reviews: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    if (generation.currentReviewStage !== ReviewStage.REQUIREMENT_CLARIFICATION) {
      return NextResponse.json(
        { error: 'Not in clarification stage', currentStage: generation.currentReviewStage },
        { status: 400 }
      );
    }

    const generatingError = await assertNotGenerating({ courseId: generation.courseId });
    if (generatingError) return generatingError;

    const currentReview = generation.reviews[0];
    if (!currentReview) {
      return NextResponse.json({ error: 'No active review found' }, { status: 400 });
    }

    // 更新审核记录和 generation
    await prisma.$transaction([
      prisma.generationReview.update({
        where: { id: currentReview.id },
        data: {
          reviewData: {
            ...(currentReview.reviewData as Record<string, unknown>),
            clarificationAction: skip ? 'SKIP_CLARIFICATION' : 'CLARIFICATION_ANSWERED',
            answers: skip ? {} : answers,
          },
        },
      }),
      prisma.tutorialGeneration.update({
        where: { id },
        data: {
          clarificationAnswers: skip ? {} : answers,
        },
      }),
    ]);

    // 触发 workflow 继续
    await generationQueue.add(
      'resume-generation',
      {
        generationId: id,
        reviewId: currentReview.id,
        action: skip ? 'SKIP_CLARIFICATION' : 'CLARIFICATION_ANSWERED',
      },
      {
        jobId: `${id}-resume-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      }
    );

    return NextResponse.json({
      success: true,
      message: skip ? 'Skipped clarification' : 'Answers submitted',
      status: GenerationStatus.PENDING_REVIEW,
    });
  } catch (error) {
    console.error('Failed to submit clarification:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
