import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
    });

    if (!generation) {
      return NextResponse.json(
        { error: '任务不存在' },
        { status: 404 }
      );
    }

    // Cascade delete: use transaction to delete all related data
    await prisma.$transaction([
      // Delete associated Course (will cascade to Chapter, Section, Exercise)
      ...(generation.courseId ? [
        prisma.course.delete({
          where: { id: generation.courseId },
        })
      ] : []),
      // Delete SearchResult
      prisma.searchResult.deleteMany({
        where: { generationId: id },
      }),
      // Delete GenerationReview
      prisma.generationReview.deleteMany({
        where: { generationId: id },
      }),
      // Delete LangGraphCheckpoint (via threadId)
      ...(generation.threadId ? [
        prisma.langGraphCheckpoint.deleteMany({
          where: { threadId: generation.threadId },
        })
      ] : []),
      // Delete TutorialGeneration itself
      prisma.tutorialGeneration.delete({
        where: { id },
      }),
    ]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete generation:', error);
    return NextResponse.json(
      { error: '删除失败' },
      { status: 500 }
    );
  }
}
