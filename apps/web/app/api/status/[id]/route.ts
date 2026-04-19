import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: {
        course: {
          include: {
            chapters: {
              orderBy: { order: 'asc' as const },
              select: {
                id: true,
                order: true,
                title: true,
                aiGenerationStatus: true,
                revisionCount: true,
                isPublished: true,
              },
            },
          },
        },
        // 包含当前待审核记录
        reviews: {
          take: 1,
          orderBy: { createdAt: 'desc' as const },
          select: {
            id: true,
            stage: true,
            reviewData: true,
            action: true,
            comment: true,
            reviewedBy: true,
            reviewedAt: true,
            createdAt: true,
          },
        },
      },
    });

    // 获取当前章节的 sections（在 WRITING 或 CHAPTER_REVIEW 阶段）
    let currentChapterSections = null;
    const currentChapter = generation?.course?.chapters[generation.currentChapterIndex];
    if (currentChapter && (generation?.status === 'WRITING' || generation?.currentReviewStage === 'CHAPTER_REVIEW')) {
      currentChapterSections = await prisma.section.findMany({
        where: { chapterId: currentChapter.id },
        orderBy: { order: 'asc' },
        select: {
          id: true,
          order: true,
          title: true,
          keyPoints: true,
          status: true,
          targetLength: true,
          content: true,
        },
      });
    }

    if (!generation) {
      return NextResponse.json(
        { error: 'Generation not found' },
        { status: 404 }
      );
    }

    // 获取当前待审核记录的详细信息
    const pendingReview = generation.reviews[0] || null;

    return NextResponse.json({
      id: generation.id,
      topic: generation.topic,
      targetAudience: generation.targetAudience,
      status: generation.status,
      createdAt: generation.createdAt,
      updatedAt: generation.updatedAt,
      courseId: generation.courseId,
      skillDescription: generation.skillDescription,
      // 审核相关状态
      currentReviewStage: generation.currentReviewStage,
      currentReviewId: generation.currentReviewId,
      currentChapterIndex: generation.currentChapterIndex,
      reviewFeedback: generation.reviewFeedback,
      currentChapterSections,
      // 各阶段通过标记
      researchApproved: generation.researchApproved,
      outlineApproved: generation.outlineApproved,
      chaptersApproved: generation.chaptersApproved,
      exercisesApproved: generation.exercisesApproved,
      // 课程状态
      courseStatus: generation.course?.aiGenerationStatus,
      isCourseGenerating:
        generation.course?.aiGenerationStatus === 'GENERATING' ||
        generation.course?.aiGenerationStatus === 'VALIDATING',
      readyChapterCount:
        generation.course?.chapters.filter((c) => c.aiGenerationStatus === 'READY')
          .length || 0,
      totalChapterCount: generation.course?.chapters.length || 0,
      // 章节列表
      chapters: generation.course?.chapters || [],
      // 当前待审核详情
      pendingReview: pendingReview,
      // 需求澄清阶段数据
      clarificationQuestions: generation.clarificationQuestions,
      clarificationAnswers: generation.clarificationAnswers,
      // 展示用字段
      estimatedDuration: generation.estimatedDuration,
      rejectionReason: generation.rejectionReason,
      errorMessage: generation.errorMessage,
    });
  } catch (error) {
    console.error('Failed to get generation status:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
