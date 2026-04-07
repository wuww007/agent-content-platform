import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: {
        course: {
          include: {
            chapters: {
              orderBy: { order: 'asc' },
              select: {
                order: true,
                title: true,
                aiGenerationStatus: true,
                revisionCount: true,
              },
            },
          },
        },
      },
    });

    if (!generation) {
      return NextResponse.json(
        { error: 'Generation not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      id: generation.id,
      topic: generation.topic,
      targetAudience: generation.targetAudience,
      status: generation.status,
      createdAt: generation.createdAt,
      updatedAt: generation.updatedAt,
      courseId: generation.courseId,
      chapters: generation.course?.chapters || [],
    });
  } catch (error) {
    console.error('Failed to get generation status:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
