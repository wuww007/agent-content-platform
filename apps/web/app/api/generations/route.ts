import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus } from '@prisma/client';
import { Queue } from 'bullmq';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

export async function GET() {
  try {
    const generations = await prisma.tutorialGeneration.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        course: {
          include: {
            chapters: {
              select: { aiGenerationStatus: true },
            },
          },
        },
      },
    });

    return NextResponse.json({
      generations: generations.map((g) => {
        const totalChapterCount = g.course?.chapters.length || 0;
        const readyChapterCount =
          g.course?.chapters.filter((c) => c.aiGenerationStatus === 'READY')
            .length || 0;
        const courseStatus = g.course?.aiGenerationStatus;
        const isCourseGenerating =
          courseStatus === 'GENERATING' || courseStatus === 'VALIDATING';
        return {
          id: g.id,
          topic: g.topic,
          targetAudience: g.targetAudience,
          status: g.status,
          createdAt: g.createdAt,
          updatedAt: g.updatedAt,
          courseId: g.courseId,
          chapterCount: totalChapterCount,
          readyChapterCount,
          totalChapterCount,
          courseStatus,
          isCourseGenerating,
          skillDescription: g.skillDescription,
          currentReviewStage: g.currentReviewStage,
        };
      }),
    });
  } catch (error) {
    console.error('Failed to list generations:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { topic, targetAudience = 'beginners' } = body;

    if (!topic || typeof topic !== 'string') {
      return NextResponse.json(
        { error: 'Topic is required' },
        { status: 400 }
      );
    }

    // Create generation record
    const generation = await prisma.tutorialGeneration.create({
      data: {
        topic,
        targetAudience,
        status: GenerationStatus.RESEARCHING,
      },
    });

    // Add to queue
    await generationQueue.add(
      'generate-tutorial',
      {
        generationId: generation.id,
        topic,
        targetAudience,
      },
      {
        jobId: generation.id,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
      }
    );

    return NextResponse.json({
      id: generation.id,
      topic: generation.topic,
      status: generation.status,
    }, { status: 201 });
  } catch (error) {
    console.error('Failed to create generation:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
