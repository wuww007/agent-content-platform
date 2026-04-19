import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { ReviewStage, ReviewAction, GenerationStatus, ChapterAIGenerationStatus, SectionStatus } from '@prisma/client';
import { getPrismaContext, hasPrismaContext } from '../../core/prisma-context.js';
import { interrupt, GraphInterrupt } from '@langchain/langgraph';

// Clarification action types
export type ClarificationAction =
  | 'CLARIFICATION_ANSWERED'
  | 'SCHEME_SELECTED'
  | 'SKIP_CLARIFICATION'
  | 'REGENERATE_SCHEMES';

/**
 * 人工审核检查节点
 * 检查当前是否有待审核项，根据审核结果决定下一步
 * 使用 LangGraph 1.2.x 的 interrupt() 函数触发中断
 */
export async function humanReviewNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!hasPrismaContext()) {
    throw new Error('Prisma client not set. Call setPrismaContext() before running the graph.');
  }

  logger.info({
    generationId: state.generationId,
    currentReviewStage: state.currentReviewStage,
    pendingReviewId: state.pendingReviewId,
  }, 'Checking human review status');

  try {
    // 如果没有待审核ID，说明审核流程有问题
    if (!state.pendingReviewId) {
      logger.warn({ generationId: state.generationId }, 'No pending review ID found');
      return {
        status: GenerationStatus.FAILED,
      };
    }

    // 获取当前审核记录的状态
    const review = await getPrismaContext().generationReview.findUnique({
      where: { id: state.pendingReviewId },
    });

    if (!review) {
      throw new Error(`Review record not found: ${state.pendingReviewId}`);
    }

    // 如果还未审核，触发中断等待人工审核
    const reviewData = review.reviewData as Record<string, any> | undefined;
    const clarificationAction = reviewData?.clarificationAction as ClarificationAction | undefined;

    if (!review.action && !clarificationAction) {
      logger.info({
        reviewId: review.id,
        stage: review.stage,
        generationId: state.generationId,
      }, 'Waiting for human review - calling interrupt()');

      // 使用 interrupt() 触发中断，等待人工审核
      // 第二个参数是中断的上下文信息
      interrupt({
        type: 'human_review',
        reviewId: review.id,
        stage: review.stage,
        reviewData: review.reviewData,
        message: 'Waiting for human review',
      });

      // interrupt() 会抛出特殊错误中断执行，不会执行到这里
      // 但为了类型安全，返回一个状态
      return {
        status: GenerationStatus.PENDING_REVIEW,
      };
    }

    // 根据审核结果处理
    logger.info({
      reviewId: review.id,
      action: review.action,
      clarificationAction,
      stage: review.stage,
    }, 'Review decision received');

    // 优先处理标准审核 action
    if (review.action) {
      switch (review.action) {
        case ReviewAction.APPROVE:
          return handleApprove(state, review.stage);

        case ReviewAction.REJECT:
          return handleReject(state);

        case ReviewAction.REGENERATE:
          return handleRegenerate(state, review);

        default:
          throw new Error(`Unknown review action: ${review.action}`);
      }
    }

    // 处理 clarification 特殊 action（用户提交回答或选择方案）
    if (clarificationAction) {
      logger.info({
        clarificationAction,
        stage: review.stage,
        generationId: state.generationId,
      }, "Handling clarification action");
      return handleClarificationAction(state, review.stage, clarificationAction);
    }

    throw new Error('Unexpected state: no action or clarificationAction found');
  } catch (error) {
    if (error instanceof GraphInterrupt) {
      throw error;
    }
    logger.error({ err: error, generationId: state.generationId }, 'Human review node failed');
    throw error;
  }
}

/**
 * 将所有章节的草稿内容发布到 publishedContent
 */
async function publishAllSections(generationId: string): Promise<void> {
  const prisma = getPrismaContext();
  const sections = await prisma.section.findMany({
    where: { chapter: { generationId } },
    select: { id: true, content: true },
  });

  // 包装在事务中保证原子性
  await prisma.$transaction(
    sections
      .filter((s) => s.content)
      .map((s) =>
        prisma.section.update({
          where: { id: s.id },
          data: { publishedContent: s.content },
        })
      )
  );

  logger.info({ generationId, count: sections.filter((s) => s.content).length }, 'All sections published');
}

/**
 * 审核通过，进入下一阶段
 */
async function handleApprove(
  state: TutorialGenState,
  stage: ReviewStage
): Promise<Partial<TutorialGenState>> {
  logger.info({ stage, generationId: state.generationId }, 'Review approved, proceeding to next stage');

  let nextStatus: GenerationStatus;
  const updateData: any = {};

  switch (stage) {
    case ReviewStage.RESEARCH_REVIEW:
      updateData.researchApproved = true;
      nextStatus = GenerationStatus.PLANNING;
      break;

    case ReviewStage.OUTLINE_REVIEW:
      updateData.outlineApproved = true;
      nextStatus = GenerationStatus.WRITING;
      break;

    case ReviewStage.CHAPTER_REVIEW: {
      // 检查是否还有下一章需要写
      const chapters = await getPrismaContext().chapter.findMany({
        where: { generationId: state.generationId },
        orderBy: { order: 'asc' },
      });

      const nextChapterIndex = (state.currentChapterIndex || 0) + 1;

      if (nextChapterIndex >= chapters.length) {
        // 所有章节完成：将草稿内容发布到 publishedContent
        await publishAllSections(state.generationId);
        updateData.chaptersApproved = true;
        nextStatus = GenerationStatus.GENERATING_EXERCISES;
        if (chapters.length > 0) {
          await getPrismaContext().course.update({
            where: { id: chapters[0].courseId },
            data: { aiGenerationStatus: ChapterAIGenerationStatus.READY },
          });
        }
      } else {
        // 还有下一章
        updateData.currentChapterIndex = nextChapterIndex;
        nextStatus = GenerationStatus.WRITING;
      }
      break;
    }

    case ReviewStage.EXERCISE_REVIEW:
      updateData.exercisesApproved = true;
      nextStatus = GenerationStatus.APPROVED;
      break;

    case ReviewStage.REQUIREMENT_CLARIFICATION: {
      const review = await getPrismaContext().generationReview.findUnique({
        where: { id: state.pendingReviewId! },
      });
      const reviewData = review?.reviewData as Record<string, any> | undefined;
      const action = reviewData?.clarificationAction as ClarificationAction;

      if (action === 'SCHEME_SELECTED') {
        // 提取选中的方案
        const selectedScheme = reviewData?.selectedScheme;
        updateData.selectedScheme = selectedScheme;
        nextStatus = GenerationStatus.RESEARCHING;
      } else {
        // 其他情况（回答完成、跳过）保持在当前阶段
        nextStatus = GenerationStatus.PENDING_REVIEW;
      }
      break;
    }

    default:
      throw new Error(`Unknown review stage: ${stage}`);
  }

  // 更新任务状态
  await getPrismaContext().tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      ...updateData,
      status: nextStatus,
      currentReviewStage: null,
      currentReviewId: null,
    },
  });

  // 对于 REQUIREMENT_CLARIFICATION 阶段，保留 clarificationAnswers 以便 routing 函数判断下一步
  if (stage === ReviewStage.REQUIREMENT_CLARIFICATION) {
    return {
      status: nextStatus,
      currentReviewStage: undefined,
      pendingReviewId: undefined,
      reviewFeedback: undefined,
      clarificationAnswers: state.clarificationAnswers,
      selectedScheme: updateData.selectedScheme,
    };
  }

  // 根据 stage 返回对应的 approved 标志，确保 state 正确更新
  const approvedFlags: Partial<TutorialGenState> = {};
  if (stage === ReviewStage.RESEARCH_REVIEW) approvedFlags.researchApproved = true;
  if (stage === ReviewStage.OUTLINE_REVIEW) approvedFlags.outlineApproved = true;
  if (stage === ReviewStage.CHAPTER_REVIEW && updateData.chaptersApproved === true) approvedFlags.chaptersApproved = true;
  if (stage === ReviewStage.EXERCISE_REVIEW) approvedFlags.exercisesApproved = true;

  const chapterIndexFlag: Partial<TutorialGenState> = {};
  if (stage === ReviewStage.CHAPTER_REVIEW && updateData.currentChapterIndex !== undefined) {
    chapterIndexFlag.currentChapterIndex = updateData.currentChapterIndex;
  }

  return {
    status: nextStatus,
    currentReviewStage: undefined,
    pendingReviewId: undefined,
    reviewFeedback: undefined,
    ...approvedFlags,
    ...chapterIndexFlag,
  };
}

/**
 * 审核拒绝，终止流程
 */
async function handleReject(state: TutorialGenState): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Review rejected, terminating workflow');

  await getPrismaContext().tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      status: GenerationStatus.REJECTED,
      currentReviewStage: null,
      currentReviewId: null,
    },
  });

  return {
    status: GenerationStatus.REJECTED,
    finalStatus: GenerationStatus.REJECTED,
    currentReviewStage: undefined,
    pendingReviewId: undefined,
  };
}

/**
 * 处理需求澄清阶段的特殊 action
 * CLARIFICATION_ANSWERED: 用户已回答，继续到 requirementClarification 节点生成方案
 * SKIP_CLARIFICATION: 跳过澄清，直接进入 research
 * SCHEME_SELECTED: 已由 handleApprove 处理
 * REGENERATE_SCHEMES: 重新生成方案
 */
async function handleClarificationAction(
  state: TutorialGenState,
  stage: ReviewStage,
  clarificationAction: ClarificationAction
): Promise<Partial<TutorialGenState>> {
  logger.info({
    clarificationAction,
    stage,
    generationId: state.generationId,
  }, 'Processing clarification action');

  switch (clarificationAction) {
    case 'CLARIFICATION_ANSWERED': {
      // 用户已回答，清除当前审核记录，让流程继续到 requirementClarification 节点生成方案
      await getPrismaContext().tutorialGeneration.update({
        where: { id: state.generationId },
        data: {
          currentReviewId: null,
        },
      });

      return {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: undefined,
        pendingReviewId: undefined,
        // 保留 clarificationAnswers，否则 routeAfterHumanReview 无法判断是否需要生成方案
        clarificationAnswers: state.clarificationAnswers,
      };
    }

    case 'SKIP_CLARIFICATION': {
      // 用户跳过澄清，直接进入研究阶段
      await getPrismaContext().tutorialGeneration.update({
        where: { id: state.generationId },
        data: {
          currentReviewId: null,
        },
      });

      return {
        status: GenerationStatus.RESEARCHING,
        currentReviewStage: undefined,
        pendingReviewId: undefined,
        clarificationAnswers: state.clarificationAnswers,
      };
    }

    case 'REGENERATE_SCHEMES': {
      // 清除已生成的方案，保留回答，让用户继续等待新方案
      await getPrismaContext().tutorialGeneration.update({
        where: { id: state.generationId },
        data: {
          proposedSchemes: undefined,
          currentReviewId: null,
        },
      });

      return {
        proposedSchemes: undefined,
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: undefined,
        pendingReviewId: undefined,
        reviewFeedback: 'Regenerating schemes',
      };
    }

    default:
      throw new Error(`Unknown clarification action: ${clarificationAction}`);
  }
}

/**
 * 需要重新生成，回到对应阶段
 */
async function handleRegenerate(
  state: TutorialGenState,
  review: { stage: ReviewStage; comment: string | null }
): Promise<Partial<TutorialGenState>> {
  logger.info({
    stage: review.stage,
    comment: review.comment,
    generationId: state.generationId,
  }, 'Regeneration requested');

  // 根据审核阶段决定回到哪个状态
  let backToStatus: GenerationStatus;
  let sectionLevelRegenOrder: number | undefined;

  switch (review.stage) {
    case ReviewStage.RESEARCH_REVIEW:
      backToStatus = GenerationStatus.RESEARCHING;
      break;

    case ReviewStage.OUTLINE_REVIEW:
      backToStatus = GenerationStatus.PLANNING;
      break;

    case ReviewStage.CHAPTER_REVIEW: {
      backToStatus = GenerationStatus.WRITING;

      const chapter = await getPrismaContext().chapter.findFirst({
        where: {
          generationId: state.generationId,
          order: state.currentChapterIndex,
        },
      });

      if (chapter) {
        let isSectionLevelRegen = false;

        // 尝试解析 section 级别的重新生成请求
        // comment 格式: {"sectionId":"...","feedback":"..."} (由 API 端点写入)
        if (review.comment) {
          try {
            const parsed = JSON.parse(review.comment);
            if (
              typeof parsed.sectionId === 'string' &&
              parsed.sectionId.length > 0 &&
              typeof parsed.feedback === 'string'
            ) {
              const targetSection = await getPrismaContext().section.findFirst({
                where: { id: parsed.sectionId, chapterId: chapter.id },
              });

              if (targetSection) {
                isSectionLevelRegen = true;
                sectionLevelRegenOrder = targetSection.order;
                // section reset 已由 API 端点完成，此处仅设置 resume 起始位置
              }
            }
          } catch {
            // 解析失败，回退到整章重新生成
          }
        }

        if (!isSectionLevelRegen) {
          const existingSections = await getPrismaContext().section.findMany({
            where: { chapterId: chapter.id },
          });

          if (existingSections.length > 0) {
            await getPrismaContext().section.updateMany({
              where: { chapterId: chapter.id },
              data: {
                content: '',
                status: SectionStatus.OUTLINED,
              },
            });
          } else {
            await getPrismaContext().chapter.updateMany({
              where: {
                generationId: state.generationId,
                order: state.currentChapterIndex,
              },
              data: {
                aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE,
              },
            });
          }

          await getPrismaContext().chapter.update({
            where: { id: chapter.id },
            data: {
              aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
            },
          });
        }
      }
      break;
    }

    case ReviewStage.EXERCISE_REVIEW:
      backToStatus = GenerationStatus.GENERATING_EXERCISES;
      break;

    case ReviewStage.REQUIREMENT_CLARIFICATION: {
      backToStatus = GenerationStatus.PENDING_REVIEW;
      // 清除已生成的方案，保留回答
      await getPrismaContext().tutorialGeneration.update({
        where: { id: state.generationId },
        data: {
          proposedSchemes: undefined,
        },
      });
      break;
    }

    default:
      throw new Error(`Unknown review stage: ${review.stage}`);
  }

  // 更新任务状态
  await getPrismaContext().tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      status: backToStatus,
      currentReviewStage: null,
      currentReviewId: null,
      reviewFeedback: review.comment,
    },
  });

  const returnData: Partial<TutorialGenState> = {
    status: backToStatus,
    currentReviewStage: review.stage,
    pendingReviewId: undefined,
    reviewFeedback: review.comment || undefined,
  };

  if (review.stage === ReviewStage.CHAPTER_REVIEW) {
    returnData.writingPhase = 'expanding' as any;
    returnData.currentSectionIndex = sectionLevelRegenOrder ?? 0;
  }

  return returnData;
}

/**
 * 创建章节审核记录
 * 在章节内容生成完成后调用
 */
export async function createChapterReview(
  generationId: string,
  chapterIndex: number,
  chapterTitle: string,
  chapterContent: string,
  chapterId: string,
  sections?: Array<{
    id: string;
    order: number;
    title: string;
    keyPoints: any;
    status: string;
    targetLength: number | null;
  }>
) {
  return getPrismaContext().generationReview.create({
    data: {
      generationId,
      stage: ReviewStage.CHAPTER_REVIEW,
      reviewData: {
        chapterIndex,
        chapterTitle,
        chapterContent: chapterContent.slice(0, 5000), // 限制大小
        chapterId,
        sections,
      },
    },
  });
}
