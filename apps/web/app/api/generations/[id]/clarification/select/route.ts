import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, ReviewStage, Prisma } from '@prisma/client';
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
 * POST /api/generations/:id/clarification/select
 * 选择教程方案
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { schemeId } = await request.json();

    if (!schemeId) {
      return NextResponse.json({ error: 'schemeId is required' }, { status: 400 });
    }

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

    // 查找选中的方案
    interface Scheme {
      id: string;
      title: string;
      description: string;
      targetAudience: string;
      estimatedDuration: string;
      learningObjectives: string[];
      prerequisites: string[];
      searchKeywords: string[];
    }
    const schemes = (generation.proposedSchemes as unknown) as Scheme[];
    const selectedScheme = schemes?.find((s) => s.id === schemeId);

    if (!selectedScheme) {
      return NextResponse.json(
        { error: 'Scheme not found', availableSchemes: schemes?.map((s) => s.id) },
        { status: 404 }
      );
    }

    const currentReview = generation.reviews[0];
    if (!currentReview) {
      return NextResponse.json({ error: 'No active review found' }, { status: 400 });
    }

    // 更新审核记录和 generation
    const reviewDataUpdate: Prisma.InputJsonValue = {
      ...((currentReview.reviewData as Record<string, unknown>) || {}),
      clarificationAction: 'SCHEME_SELECTED',
      selectedScheme: selectedScheme as unknown as Prisma.InputJsonValue,
    };
    await prisma.$transaction([
      prisma.generationReview.update({
        where: { id: currentReview.id },
        data: {
          action: 'APPROVE',
          reviewData: reviewDataUpdate,
        },
      }),
      prisma.tutorialGeneration.update({
        where: { id },
        data: {
          selectedScheme: selectedScheme as unknown as Prisma.InputJsonValue,
        },
      }),
    ]);

    // 触发 workflow 继续
    await generationQueue.add(
      'resume-generation',
      {
        generationId: id,
        reviewId: currentReview.id,
        action: 'APPROVE',
      },
      {
        jobId: `${id}-resume-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      }
    );

    return NextResponse.json({
      success: true,
      message: 'Scheme selected, starting research',
      status: GenerationStatus.RESEARCHING,
      scheme: selectedScheme,
    });
  } catch (error) {
    console.error('Failed to select scheme:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
