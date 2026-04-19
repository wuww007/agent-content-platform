import type { ChatAnthropic } from "@langchain/anthropic";
import { getModel } from "../../core/model-factory.js";
import {
  TutorialGenState,
  ClarificationQuestion,
  TutorialScheme,
} from "../state.js";
import { logger } from "../../core/logger.js";
import { ReviewStage, GenerationStatus } from "@prisma/client";
import {
  generateClarificationQuestionsPrompt,
  generateSchemesPrompt,
} from "../prompts/clarification.js";
import { getPrismaContext, hasPrismaContext } from "../../core/prisma-context.js";
import {
  QuestionsResponseSchema,
  SchemesResponseSchema,
} from "../schemas/clarification.js";

/**
 * 需求澄清节点
 * 根据 skillDescription 生成澄清问题，或基于回答生成方案
 */
export async function requirementClarificationNode(
  state: TutorialGenState,
): Promise<Partial<TutorialGenState>> {
  logger.info(
    {
      generationId: state.generationId,
      hasQuestions: !!state.clarificationQuestions?.length,
      hasAnswers: !!state.clarificationAnswers && Object.keys(state.clarificationAnswers).length > 0,
      hasSchemes: !!state.proposedSchemes?.length,
      hasSelected: !!state.selectedScheme,
    },
    "Starting requirement clarification node",
  );

  if (!hasPrismaContext()) {
    throw new Error(
      "Prisma client not set. Call setPrismaContext() before running.",
    );
  }

  try {
    // 从数据库获取完整的 generation 数据（包括 clarification 相关字段）
    // 不依赖 state，因为 checkpoint 恢复的状态可能不完整
    const generation = await getPrismaContext().tutorialGeneration.findUnique({
      where: { id: state.generationId },
      select: {
        skillDescription: true,
        targetAudience: true,
        clarificationQuestions: true,
        clarificationAnswers: true,
        proposedSchemes: true,
        selectedScheme: true,
      },
    });

    if (!generation?.skillDescription) {
      // 如果没有 skillDescription，跳过澄清阶段
      logger.info(
        { generationId: state.generationId },
        "No skillDescription, skipping clarification",
      );
      return {};
    }

    // 使用数据库中的数据，而不是 state（checkpoint 可能不完整）
    const clarificationQuestions =
      generation.clarificationQuestions as unknown as
        | ClarificationQuestion[]
        | undefined;
    const clarificationAnswers = generation.clarificationAnswers as unknown as
      | Record<string, string>
      | undefined;
    const proposedSchemes = generation.proposedSchemes as unknown as
      | TutorialScheme[]
      | undefined;
    const selectedScheme = generation.selectedScheme as unknown as
      | TutorialScheme
      | undefined;

    logger.info(
      {
        generationId: state.generationId,
        hasQuestions: !!clarificationQuestions?.length,
        hasAnswers:
          !!clarificationAnswers &&
          Object.keys(clarificationAnswers).length > 0,
        hasSchemes: !!proposedSchemes?.length,
        hasSelected: !!selectedScheme,
      },
      "Clarification state from database",
    );

    // 步骤 1: 如果没有问题，生成问题
    if (!clarificationQuestions || clarificationQuestions.length === 0) {
      return await generateQuestions(
        state,
        generation.skillDescription,
        generation.targetAudience,
      );
    }

    // 步骤 2: 如果有问题但无回答，等待用户回答（会在 humanReview 节点中断）
    if (
      !clarificationAnswers ||
      Object.keys(clarificationAnswers).length === 0
    ) {
      logger.info(
        { generationId: state.generationId },
        "Waiting for clarification answers",
      );
      return {
        clarificationQuestions,
      };
    }

    // 步骤 3: 如果有回答但没有方案，生成方案
    if (!proposedSchemes || proposedSchemes.length === 0) {
      return await generateSchemes(
        state,
        generation.skillDescription,
        generation.targetAudience,
        clarificationAnswers,
      );
    }

    // 步骤 4: 如果有方案但无选择，等待用户选择（会在 humanReview 节点中断）
    if (!selectedScheme) {
      logger.info(
        { generationId: state.generationId },
        "Waiting for scheme selection",
      );
      return {
        proposedSchemes,
      };
    }

    // 步骤 5: 已有选择，直接进入 research
    logger.info(
      { generationId: state.generationId, schemeId: selectedScheme.id },
      "Scheme selected, proceeding to research",
    );
    return {
      selectedScheme,
    };
  } catch (error) {
    logger.error(
      { err: error, generationId: state.generationId },
      "Requirement clarification failed",
    );
    throw error;
  }
}

/**
 * 生成澄清问题
 */
async function generateQuestions(
  state: TutorialGenState,
  skillDescription: string,
  targetAudience: string,
): Promise<Partial<TutorialGenState>> {
  logger.info(
    { generationId: state.generationId },
    "Generating clarification questions",
  );

  const prompt = generateClarificationQuestionsPrompt(
    skillDescription,
    targetAudience,
  );

  let questions: ClarificationQuestion[] = [];
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const model = (await getModel({ temperature: 0.3 })) as ChatAnthropic;
      const structuredModel = model.withStructuredOutput(QuestionsResponseSchema, {
        name: "questions_response",
        strict: true,
      });
      const result = await structuredModel.invoke(prompt);
      questions = result.questions;
      break;
    } catch (e) {
      logger.warn(
        { err: e, generationId: state.generationId, attempt },
        "Structured output parsing failed for questions, retrying",
      );
      if (attempt === maxRetries) {
        questions = getDefaultQuestions();
      }
    }
  }

  // 创建审核记录
  const review = await getPrismaContext().generationReview.create({
    data: {
      generationId: state.generationId,
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      reviewData: {
        type: "questions",
        questions: questions as unknown as any,
        skillDescription,
        targetAudience,
      },
    },
  });

  // 更新 generation 状态
  await getPrismaContext().tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      currentReviewId: review.id,
      clarificationQuestions: questions as unknown as any,
    },
  });

  logger.info(
    {
      generationId: state.generationId,
      questionCount: questions.length,
      reviewId: review.id,
    },
    "Clarification questions generated",
  );

  return {
    clarificationQuestions: questions,
    status: GenerationStatus.PENDING_REVIEW,
    currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
    pendingReviewId: review.id,
  };
}

/**
 * 生成教程方案
 */
async function generateSchemes(
  state: TutorialGenState,
  skillDescription: string,
  targetAudience: string,
  answers: Record<string, string>,
): Promise<Partial<TutorialGenState>> {
  logger.info(
    { generationId: state.generationId, answersKeys: Object.keys(answers) },
    "Generating tutorial schemes",
  );

  // 检查重新生成次数
  const generation = await getPrismaContext().tutorialGeneration.findUnique({
    where: { id: state.generationId },
    select: { clarificationAttempts: true },
  });

  const attempts = generation?.clarificationAttempts || 0;
  if (attempts >= 3) {
    logger.warn(
      { generationId: state.generationId, attempts },
      "Max regeneration attempts reached",
    );
  }

  const prompt = generateSchemesPrompt(
    skillDescription,
    targetAudience,
    answers,
  );

  let schemes: TutorialScheme[] = [];
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const model = (await getModel({ temperature: 0.3 })) as ChatAnthropic;
      const structuredModel = model.withStructuredOutput(SchemesResponseSchema, {
        name: "schemes_response",
        strict: true,
      });
      const result = await structuredModel.invoke(prompt);
      schemes = result.schemes;
      break;
    } catch (e) {
      logger.warn(
        { err: e, generationId: state.generationId, attempt },
        "Structured output parsing failed for schemes, retrying",
      );
      if (attempt === maxRetries) {
        schemes = [getFallbackScheme(skillDescription, targetAudience)];
      }
    }
  }

  // 确保每个 scheme 有 id
  schemes = schemes.map((s, i) => ({
    ...s,
    id: s.id || `scheme-${i + 1}`,
  }));

  // 创建新的审核记录（方案选择）
  const review = await getPrismaContext().generationReview.create({
    data: {
      generationId: state.generationId,
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      reviewData: {
        type: "schemes",
        schemes: schemes as unknown as any,
        answers,
      },
    },
  });

  // 更新 generation
  await getPrismaContext().tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      currentReviewId: review.id,
      proposedSchemes: schemes as unknown as any,
      clarificationAttempts: attempts + 1,
    },
  });

  logger.info(
    {
      generationId: state.generationId,
      schemeCount: schemes.length,
      reviewId: review.id,
    },
    "Tutorial schemes generated",
  );

  return {
    proposedSchemes: schemes,
    status: GenerationStatus.PENDING_REVIEW,
    currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
    pendingReviewId: review.id,
  };
}

/**
 * 默认问题列表（AI 生成失败时使用）
 */
function getDefaultQuestions(): ClarificationQuestion[] {
  return [
    {
      id: "difficulty",
      text: "您希望教程的难度级别是？",
      type: "single_choice",
      options: [
        { value: "beginner", label: "入门（基础概念）" },
        { value: "intermediate", label: "进阶（实战技巧）" },
        { value: "advanced", label: "高级（深入原理）" },
      ],
    },
    {
      id: "application",
      text: "主要应用场景是什么？",
      type: "text",
      options: [],
    },
    {
      id: "duration",
      text: "预期学习时长？",
      type: "single_choice",
      options: [
        { value: "short", label: "短时间（2-4小时）" },
        { value: "medium", label: "中等（6-10小时）" },
        { value: "long", label: "深度（12+小时）" },
      ],
    },
  ];
}

/**
 * 回退方案（AI 生成失败时使用）
 */
function getFallbackScheme(
  skillDescription: string,
  targetAudience: string,
): TutorialScheme {
  return {
    id: "scheme-1",
    title: `${skillDescription}完整教程`,
    description: `为${targetAudience}设计的${skillDescription}系统教程`,
    targetAudience,
    learningObjectives: ["掌握核心概念", "具备实战能力"],
    estimatedDuration: "8小时",
    prerequisites: ["相关基础知识"],
    searchKeywords: [skillDescription, "tutorial", "guide"],
  };
}
