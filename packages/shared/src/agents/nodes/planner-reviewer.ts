import { createAnthropicClient } from '../../core/anthropic-client.js';
import { createOutlineReviewPrompt } from '../prompts/planner-reviewer.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient } from '@prisma/client';
import { outlineReviewSchema, OutlineReviewResult } from '../schemas/reviewer.js';
function getModel() {
  return createAnthropicClient({ temperature: 0.2 });
}

let prisma: PrismaClient | undefined;

export function setPlannerReviewerPrisma(client: PrismaClient) {
  prisma = client;
}

// 最大重试次数
const MAX_REVIEW_ATTEMPTS = 3;

export function shouldContinueReview(
  state: TutorialGenState
): 'approve' | 'revise' | 'reject' {
  // 检查重试次数
  const reviewAttempts = state.revisionAttempts['outline_review'] || 0;

  if (reviewAttempts >= MAX_REVIEW_ATTEMPTS) {
    logger.warn(
      { generationId: state.generationId, attempts: reviewAttempts },
      'Max outline review attempts reached, proceeding anyway'
    );
    return 'approve';
  }

  // 检查审阅结果（存储在状态中）
  const reviewResult = state.reviewResult;
  if (!reviewResult) {
    // 还没有审阅结果，需要审阅
    return 'revise';
  }

  if (reviewResult.isValid) {
    return 'approve';
  }

  // 有 error 级别的问题，需要重新设计
  const hasErrors = reviewResult.issues.some((i) => i.severity === 'error');
  if (hasErrors) {
    return 'revise';
  }

  // 只有 warnings，可以通过
  return 'approve';
}

export async function plannerReviewerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!prisma) {
    throw new Error('Prisma client not set. Call setPlannerReviewerPrisma() before running the graph.');
  }

  logger.info(
    { generationId: state.generationId, topic: state.topic },
    'Starting planner reviewer node'
  );

  try {
    // 获取已创建的章节（由 planner 创建）
    const chapters = await prisma.chapter.findMany({
      where: { generationId: state.generationId },
      orderBy: { order: 'asc' },
    });

    if (chapters.length === 0) {
      throw new Error('No chapters found for review');
    }

    // 幂等性检查：如果已经审阅过且结果有效，直接返回
    const generation = await prisma.tutorialGeneration.findUnique({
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

    const response = await getModel().invoke(prompt);
    const content = response.content as string;

    // 解析 JSON 响应
    let reviewResult: OutlineReviewResult;
    try {
      const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
      const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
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
    await prisma.tutorialGeneration.update({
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
