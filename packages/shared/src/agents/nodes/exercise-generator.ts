import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { GenerationStatus, ReviewStage, ExerciseType } from '@prisma/client';
import { getPrismaContext, hasPrismaContext } from '../../core/prisma-context.js';
import { createExerciseGeneratorLLM } from '../../core/llm-tools.js';
import { generateExercisesPrompt } from '../prompts/exercise-generator.js';
import { SectionExercises, ExerciseItem } from '../schemas/exercise.js';

const exerciseLLM = createExerciseGeneratorLLM();
const MAX_RETRIES = 1;

/**
 * 练习题生成节点
 * 为每个 section 调用 LLM 生成练习题，保存到数据库
 */
export async function exerciseGeneratorNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!hasPrismaContext()) {
    throw new Error('Prisma client not set. Call setPrismaContext() before running the graph.');
  }

  const prisma = getPrismaContext();
  const generationId = state.generationId;

  logger.info({ generationId }, 'Starting exercise generation');

  try {
    // 如果是重新生成，先清除旧的练习题
    const existingExercises = await prisma.exercise.count({
      where: { generationId },
    });
    if (existingExercises > 0) {
      logger.info({ generationId, count: existingExercises }, 'Deleting existing exercises for regeneration');
      await prisma.exercise.deleteMany({
        where: { generationId },
      });
    }

    // 获取所有章节和 sections
    const chapters = await prisma.chapter.findMany({
      where: { generationId },
      orderBy: { order: 'asc' },
      include: {
        sections: {
          orderBy: { order: 'asc' },
        },
      },
    });

    if (chapters.length === 0) {
      throw new Error('No chapters found for exercise generation');
    }

    const allExercises: Array<{
      id: string;
      question: string;
      type: string;
      options?: string[];
      answer: string;
      explanation?: string;
      difficulty: string;
      relatedChapterOrder: number;
      relatedChapterTitle: string;
    }> = [];

    let globalExerciseOrder = 0;

    for (const chapter of chapters) {
      // 同一章节内的 sections 分批并行，每批最多 3 个，避免过多并发 LLM 请求
      const sections = chapter.sections;
      const batchSize = 3;
      const sectionResults: Array<{ chapter: typeof chapter; exercises: ExerciseItem[] }> = [];

      for (let i = 0; i < sections.length; i += batchSize) {
        const batch = sections.slice(i, i + batchSize);
        const batchResults = await Promise.all(
          batch.map(async (section) => {
            logger.info(
              { generationId, chapter: chapter.title, section: section.title },
              'Generating exercises for section'
            );

            const prompt = generateExercisesPrompt({
              chapterOrder: chapter.order,
              chapterTitle: chapter.title,
              sectionOrder: section.order,
              sectionTitle: section.title,
              keyPoints: (section.keyPoints as string[]) || [],
              content: section.content || '',
            });

            let result: SectionExercises | null = null;
            let attempts = 0;

            while (attempts <= MAX_RETRIES && !result) {
              try {
                result = (await exerciseLLM.invoke(prompt)) as SectionExercises;
              } catch (error) {
                attempts++;
                logger.warn(
                  { err: error, generationId, chapter: chapter.title, section: section.title, attempt: attempts },
                  'Exercise generation failed, retrying'
                );
                if (attempts > MAX_RETRIES) {
                  throw new Error(
                    `Failed to generate exercises for section "${section.title}" after ${MAX_RETRIES + 1} attempts`
                  );
                }
              }
            }

            if (!result || !result.exercises) {
              throw new Error(`Invalid exercise generation result for section "${section.title}"`);
            }

            // 接受 3-5 道，超过 4 道时截断并警告
            const exercises = result.exercises;
            if (exercises.length < 3) {
              throw new Error(
                `Section "${section.title}" generated only ${exercises.length} exercises, minimum is 3`
              );
            }
            if (exercises.length > 4) {
              logger.warn(
                { generationId, section: section.title, count: exercises.length },
                'Generated more than 4 exercises, truncating to 4'
              );
            }

            return { chapter, exercises: exercises.slice(0, 4) };
          })
        );
        sectionResults.push(...batchResults);
      }

      // 保存到数据库（按顺序保存以保证 order 正确）
      for (const { chapter: ch, exercises } of sectionResults) {
        for (const exercise of exercises) {
          const exerciseRecord = await saveExercise(prisma, {
            chapterId: ch.id,
            generationId,
            order: globalExerciseOrder++,
            exercise,
          });

          // 格式化为前端展示格式
          const formatted = formatExerciseForReview(exercise, exerciseRecord.id, ch);
          allExercises.push(formatted);
        }
      }
    }

    // 创建 EXERCISE_REVIEW 审核记录
    const review = await prisma.generationReview.create({
      data: {
        generationId,
        stage: ReviewStage.EXERCISE_REVIEW,
        reviewData: {
          message: 'All chapters completed. Please review the generated exercises.',
          exercises: allExercises,
        },
      },
    });

    // 更新 generation 状态
    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.EXERCISE_REVIEW,
        currentReviewId: review.id,
      },
    });

    logger.info(
      { generationId, exerciseCount: allExercises.length, reviewId: review.id },
      'Exercise generation completed'
    );

    return {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.EXERCISE_REVIEW,
      pendingReviewId: review.id,
    };
  } catch (error) {
    logger.error({ err: error, generationId }, 'Exercise generation failed');

    // 清理已保存的部分数据，避免残留
    await prisma.exercise.deleteMany({ where: { generationId } });

    // 将 generation 标记为 FAILED
    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: GenerationStatus.FAILED,
        errorMessage: error instanceof Error ? error.message : 'Exercise generation failed',
      },
    });

    throw error;
  }
}

/**
 * 保存单道练习题到数据库
 */
async function saveExercise(
  prisma: ReturnType<typeof getPrismaContext>,
  params: {
    chapterId: string;
    generationId: string;
    order: number;
    exercise: ExerciseItem;
  }
) {
  const { chapterId, generationId, order, exercise } = params;

  switch (exercise.type) {
    case 'quiz': {
      return prisma.exercise.create({
        data: {
          chapterId,
          generationId,
          type: ExerciseType.QUIZ,
          requirement: 'REQUIRED',
          title: exercise.question.slice(0, 200),
          description: exercise.explanation?.slice(0, 500),
          order,
          aiGenerated: true,
          quizData: {
            create: {
              question: exercise.question,
              options: exercise.options as any,
              correctAnswer: exercise.correctAnswer,
              explanation: exercise.explanation,
            },
          },
        },
      });
    }

    case 'short_answer': {
      return prisma.exercise.create({
        data: {
          chapterId,
          generationId,
          type: ExerciseType.SHORT_ANSWER,
          requirement: 'REQUIRED',
          title: exercise.question.slice(0, 200),
          order,
          aiGenerated: true,
          shortAnswerData: {
            create: {
              question: exercise.question,
              sampleAnswer: exercise.sampleAnswer,
              keyPoints: exercise.keyPoints as any,
              difficulty: exercise.difficulty,
            },
          },
        },
      });
    }

    case 'coding': {
      return prisma.exercise.create({
        data: {
          chapterId,
          generationId,
          type: ExerciseType.CODING,
          requirement: 'OPTIONAL',
          title: exercise.question.slice(0, 200),
          order,
          aiGenerated: true,
          codingData: {
            create: {
              starterCode: exercise.starterCode,
              solution: exercise.solution,
              hints: exercise.hints,
              testCases: {
                create: exercise.testCases.map((tc, i) => ({
                  input: tc.input,
                  expectedOutput: tc.expectedOutput,
                  description: tc.description,
                  isHidden: tc.isHidden,
                  order: i,
                })),
              },
            },
          },
        },
      });
    }

    default:
      throw new Error(`Unknown exercise type: ${(exercise as any).type}`);
  }
}

/**
 * 将练习题格式化为前端展示格式
 */
function formatExerciseForReview(
  exercise: ExerciseItem,
  id: string,
  chapter: { order: number; title: string }
): {
  id: string;
  question: string;
  type: string;
  options?: string[];
  answer: string;
  explanation?: string;
  difficulty: string;
  relatedChapterOrder: number;
  relatedChapterTitle: string;
} {
  switch (exercise.type) {
    case 'quiz': {
      return {
        id,
        question: exercise.question,
        type: exercise.quizType,
        options: exercise.options.map(o => `${o.value}. ${o.label}`),
        answer: exercise.correctAnswer,
        explanation: exercise.explanation,
        difficulty: exercise.difficulty,
        relatedChapterOrder: chapter.order,
        relatedChapterTitle: chapter.title,
      };
    }

    case 'short_answer': {
      return {
        id,
        question: exercise.question,
        type: 'short_answer',
        answer: exercise.sampleAnswer,
        explanation: `评分要点: ${exercise.keyPoints.join(', ')}`,
        difficulty: exercise.difficulty,
        relatedChapterOrder: chapter.order,
        relatedChapterTitle: chapter.title,
      };
    }

    case 'coding': {
      return {
        id,
        question: `${exercise.question}\n\n编程语言: ${exercise.language}\n\n起始代码:\n\`\`\`${exercise.language}\n${exercise.starterCode}\n\`\`\``,
        type: 'code',
        answer: exercise.solution || '',
        explanation: exercise.hints.length > 0 ? `提示:\n${exercise.hints.map((h, i) => `${i + 1}. ${h}`).join('\n')}` : undefined,
        difficulty: exercise.difficulty,
        relatedChapterOrder: chapter.order,
        relatedChapterTitle: chapter.title,
      };
    }

    default:
      throw new Error(`Unknown exercise type: ${(exercise as any).type}`);
  }
}
