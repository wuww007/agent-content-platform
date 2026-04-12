import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const review = await prisma.generationReview.findUnique({
      where: { id },
      include: {
        generation: {
          select: {
            id: true,
            topic: true,
            targetAudience: true,
            status: true,
            currentReviewStage: true,
            researchApproved: true,
            outlineApproved: true,
            chaptersApproved: true,
            exercisesApproved: true,
          },
        },
        // 获取相关章节的详细信息
        ...(await getRelatedChapterData(id)),
      },
    });

    if (!review) {
      return NextResponse.json(
        { error: 'Review not found' },
        { status: 404 }
      );
    }

    // 格式化reviewData以便前端使用
    const formattedReview = {
      ...review,
      reviewData: review.reviewData as Record<string, unknown>,
    };

    return NextResponse.json({ review: formattedReview });
  } catch (error) {
    console.error('Failed to get review:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * 根据审核阶段获取相关数据
 */
async function getRelatedChapterData(reviewId: string) {
  const review = await prisma.generationReview.findUnique({
    where: { id: reviewId },
    select: { stage: true, generationId: true },
  });

  if (!review) return {};

  // 对于CHAPTER_REVIEW，返回章节内容
  if (review.stage === 'CHAPTER_REVIEW') {
    return {
      generation: {
        include: {
          chapters: {
            select: {
              id: true,
              order: true,
              title: true,
              content: true,
              description: true,
              estimatedTime: true,
            },
            orderBy: { order: 'asc' as const },
          },
        },
      },
    };
  }

  return {};
}
