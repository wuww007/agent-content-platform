import { prisma } from '@agent/shared/db';
import { NextResponse } from 'next/server';

export async function assertNotGenerating(
  identifier: { courseId?: string | null } | { generationId: string }
): Promise<NextResponse | null> {
  let courseId: string | null | undefined;

  if ('generationId' in identifier) {
    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id: identifier.generationId },
      select: { courseId: true },
    });
    courseId = generation?.courseId ?? null;
  } else {
    courseId = identifier.courseId;
  }

  if (!courseId) return null;

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { aiGenerationStatus: true },
  });

  if (
    course?.aiGenerationStatus === 'GENERATING' ||
    course?.aiGenerationStatus === 'VALIDATING'
  ) {
    return NextResponse.json(
      { error: '课程正在生成中，请等待完成后再进行操作' },
      { status: 409 }
    );
  }

  return null;
}
