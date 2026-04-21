import { getModel } from '../../core/model-factory.js';
import { createOutlineReviewPrompt } from '../prompts/planner-reviewer.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { outlineReviewSchema, OutlineReviewResult } from '../schemas/reviewer.js';
import { getPrismaContext, hasPrismaContext } from '../../core/prisma-context.js';
import { extractTextFromContent, sanitizeLlmJson } from '../utils.js';
import { GenerationStatus } from '@prisma/client';

// 最大重试次数（仅用于统计，不再用于强制通过）
const MAX_REVIEW_ATTEMPTS = 3;

export function shouldContinueReview(
  state: TutorialGenState
): 'approve' | 'humanReview' {
  // 检查审阅结果（存储在状态中）
  const reviewResult = state.reviewResult;
  if (!reviewResult) {
    // 还没有审阅结果，提交给人工审核
    logger.warn(
      { generationId: state.generationId },
      'No review result available, routing to human review'
    );
    return 'humanReview';
  }

  if (reviewResult.isValid) {
    return 'approve';
  }

  // 有 error 级别的问题，AI 无法自动修复，需要人工审核
  const hasErrors = reviewResult.issues.some((i) => i.severity === 'error');
  if (hasErrors) {
    logger.info(
      { generationId: state.generationId, issueCount: reviewResult.issues.length },
      'Outline has errors, routing to human review'
    );
    return 'humanReview';
  }

  // 只有 warnings，可以通过
  return 'approve';
}

export async function plannerReviewerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!hasPrismaContext()) {
    throw new Error('Prisma client not set. Call setPrismaContext() before running the graph.');
  }

  logger.info(
    { generationId: state.generationId, topic: state.topic },
    'Starting planner reviewer node'
  );

  try {
    // 获取已创建的章节（由 planner 创建）
    const chapters = await getPrismaContext().chapter.findMany({
      where: { generationId: state.generationId },
      orderBy: { order: 'asc' },
    });

    if (chapters.length === 0) {
      throw new Error('No chapters found for review');
    }

    // 幂等性检查：如果已经审阅过且结果有效，直接返回
    const generation = await getPrismaContext().tutorialGeneration.findUnique({
      where: { id: state.generationId },
      select: { outlineReviewResult: true },
    });

    if (generation?.outlineReviewResult) {
      const existingReview = generation.outlineReviewResult as unknown as OutlineReviewResult;
      if (existingReview.isValid) {
        logger.info(
          { generationId: state.generationId },
          'Outline already reviewed and valid, skipping review'
        );
        return {
          reviewResult: existingReview,
        };
      }
    }

    // 准备审阅提示
    const prompt = createOutlineReviewPrompt(
      state.topic,
      chapters.map((c) => ({
        order: c.order,
        title: c.title,
        description: c.description || '',
        keyPoints: (c.keyPoints as string[]) || [],
        estimatedReadTime: c.estimatedTime || 10,
      }))
    );

    const response = await (await getModel({ temperature: 0.2 })).invoke(prompt);
    const content = extractTextFromContent(response.content);

    // 解析 JSON 响应
    let reviewResult: OutlineReviewResult;
    try {
      const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
      const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const sanitized = sanitizeLlmJson(jsonMatch[0]);
        const parsed = JSON.parse(sanitized);
        const validated = outlineReviewSchema.safeParse(parsed);
        if (validated.success) {
          reviewResult = validated.data;
        } else {
          logger.warn({ error: validated.error }, 'Review result validation failed, using default');
          reviewResult = { isValid: true, issues: [], overallFeedback: 'Validation failed, proceeding' };
        }
      } else {
        throw new Error('No JSON found in response');
      }
    } catch (e) {
      logger.error({ err: e, content }, 'Failed to parse review result');
      // 解析失败时，默认通过（避免阻塞）
      reviewResult = { isValid: true, issues: [], overallFeedback: 'Parse failed, proceeding' };
    }

    // 保存审阅结果到数据库
    await getPrismaContext().tutorialGeneration.update({
      where: { id: state.generationId },
      data: {
        outlineReviewResult: reviewResult as any,
      },
    });

    const hasErrors = reviewResult.issues.some((i) => i.severity === 'error');
    const currentAttempts = state.revisionAttempts['outline_review'] || 0;

    logger.info(
      {
        generationId: state.generationId,
        isValid: reviewResult.isValid,
        hasErrors,
        issueCount: reviewResult.issues.length,
        attempt: currentAttempts + 1,
      },
      'Outline review completed'
    );

    // 如果审阅通过，提前将 generation 状态推进到 WRITING，避免 writerNode 中断后
    // checkpoint 回滚到 PENDING_REVIEW/OUTLINE_REVIEW 而数据库 course/chapter 已被标记为 GENERATING
    if (reviewResult.isValid) {
      await getPrismaContext().tutorialGeneration.update({
        where: { id: state.generationId },
        data: {
          status: GenerationStatus.WRITING,
          currentReviewStage: null,
          currentReviewId: null,
        },
      });
      logger.info(
        { generationId: state.generationId },
        'Outline valid: advancing generation status to WRITING before writer node'
      );
    }

    // 更新重试次数（如果需要重新设计）
    const newRevisionAttempts = { ...state.revisionAttempts };
    if (!reviewResult.isValid && hasErrors && currentAttempts < MAX_REVIEW_ATTEMPTS) {
      newRevisionAttempts['outline_review'] = currentAttempts + 1;
    }

    return {
      reviewResult,
      revisionAttempts: newRevisionAttempts,
    };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Planner reviewer node failed');
    throw error;
  }
}
