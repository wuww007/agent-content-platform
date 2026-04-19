import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { SectionStatus, ReviewAction } from '@prisma/client';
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
  context: { params: Promise<{ id: string; sectionId: string }> }
) {
  try {
    const { id: generationId, sectionId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const { feedback } = body;

    // Find the generation with its course chapters
    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id: generationId },
      include: { course: { include: { chapters: true } } },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    // Find the section
    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      include: { chapter: true },
    });

    if (!section) {
      return NextResponse.json({ error: 'Section not found' }, { status: 404 });
    }

    // Verify section belongs to this generation's course
    const chapterBelongs = generation.course?.chapters.some(
      (c) => c.id === section.chapterId
    );
    if (!chapterBelongs) {
      return NextResponse.json(
        { error: 'Section does not belong to this generation' },
        { status: 403 }
      );
    }

    // Check generation is in PENDING_REVIEW with CHAPTER_REVIEW stage
    if (generation.status !== 'PENDING_REVIEW' || generation.currentReviewStage !== 'CHAPTER_REVIEW') {
      return NextResponse.json(
        { error: 'Generation is not in chapter review stage' },
        { status: 400 }
      );
    }

    // Must have a current review record
    if (!generation.currentReviewId) {
      return NextResponse.json(
        { error: 'No active review record found' },
        { status: 400 }
      );
    }

    // Verify the review record exists
    const review = await prisma.generationReview.findUnique({
      where: { id: generation.currentReviewId },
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

    // Atomic update: review record + section reset + chapter status in one transaction
    await prisma.$transaction([
      prisma.generationReview.update({
        where: { id: review.id },
        data: {
          action: ReviewAction.REGENERATE,
          comment: JSON.stringify({ sectionId, feedback }),
          reviewedBy: 'user',
          reviewedAt: new Date(),
        },
      }),
      prisma.section.update({
        where: { id: sectionId },
        data: {
          content: null,
          status: SectionStatus.OUTLINED,
          revisionFeedback: feedback || null,
        },
      }),
      prisma.chapter.update({
        where: { id: section.chapterId },
        data: { aiGenerationStatus: 'GENERATING' },
      }),
    ]);

    // Trigger the resume-generation job so the worker picks up the REGENERATE action
    // Deterministic jobId prevents duplicate enqueues on retry
    await generationQueue.add(
      'resume-generation',
      {
        generationId,
        reviewId: review.id,
        action: 'REGENERATE',
      },
      {
        jobId: `${generationId}-resume-${review.id}`,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
      }
    );

    return NextResponse.json({
      success: true,
      message: 'Section regeneration started',
      sectionId,
    });
  } catch (error) {
    console.error('Section regeneration failed:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
