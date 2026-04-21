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
    let reviewData = review.reviewData as Record<string, unknown>;

    // 对于 EXERCISE_REVIEW，从 Exercise 表加载练习题数据
    if (review.stage === 'EXERCISE_REVIEW') {
      const exercises = await prisma.exercise.findMany({
        where: { generationId: review.generationId },
        orderBy: { order: 'asc' },
        include: {
          quizData: true,
          shortAnswerData: true,
          codingData: {
            include: {
              testCases: true,
            },
          },
        },
      });

      const formattedExercises = exercises.map((ex) => {
        const generation = review.generation as { chapters?: Array<{ id: string; order: number; title: string }> };
        const chapter = generation.chapters?.find((c) => c.id === ex.chapterId);
        const base = {
          id: ex.id,
          difficulty: ex.quizData?.difficulty || ex.shortAnswerData?.difficulty || 'medium',
          relatedChapterOrder: chapter?.order,
          relatedChapterTitle: chapter?.title,
        };

        if (ex.type === 'QUIZ' && ex.quizData) {
          const opts = ex.quizData.options as Array<{ label: string; value: string }>;
          return {
            ...base,
            question: ex.quizData.question,
            type: opts.length === 2 ? 'single_choice' : 'multiple_choice',
            options: opts.map((o: { label: string; value: string }) => `${o.value}. ${o.label}`),
            answer: ex.quizData.correctAnswer,
            explanation: ex.quizData.explanation,
          };
        }

        if (ex.type === 'SHORT_ANSWER' && ex.shortAnswerData) {
          return {
            ...base,
            question: ex.shortAnswerData.question,
            type: 'short_answer',
            answer: ex.shortAnswerData.sampleAnswer,
            explanation: `评分要点: ${(ex.shortAnswerData.keyPoints as string[]).join(', ')}`,
          };
        }

        if (ex.type === 'CODING' && ex.codingData) {
          const hints = ex.codingData.hints as string[];
          return {
            ...base,
            question: `${ex.title}\n\n起始代码:\n\`\`\`\n${ex.codingData.starterCode}\n\`\`\``,
            type: 'code',
            answer: ex.codingData.solution || '',
            explanation: hints.length > 0 ? `提示:\n${hints.map((h: string, i: number) => `${i + 1}. ${h}`).join('\n')}` : undefined,
          };
        }

        return base;
      });

      reviewData = {
        ...reviewData,
        exercises: formattedExercises,
      };
    }

    const formattedReview = {
      ...review,
      reviewData,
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

  // 对于EXERCISE_REVIEW，返回章节列表（用于练习题关联展示）
  if (review.stage === 'EXERCISE_REVIEW') {
    return {
      generation: {
        include: {
          chapters: {
            select: {
              id: true,
              order: true,
              title: true,
            },
            orderBy: { order: 'asc' as const },
          },
        },
      },
    };
  }

  return {};
}
