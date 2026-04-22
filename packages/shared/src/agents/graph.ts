import { Annotation, StateGraph, START, END } from "@langchain/langgraph";
import {
  TutorialGenState,
  createInitialState,
  WritingPhase,
  ClarificationQuestion,
  TutorialScheme,
} from "./state.js";
import { researchNode } from "./nodes/research.js";
import { plannerNode } from "./nodes/planner.js";
import { writerNode, shouldContinueWriting } from "./nodes/writer.js";
import { validatorNode, shouldContinueValidating } from "./nodes/validator.js";
import { humanReviewNode } from "./nodes/human-review.js";
import { exerciseGeneratorNode } from "./nodes/exercise-generator.js";
import {
  plannerReviewerNode,
  shouldContinueReview,
} from "./nodes/planner-reviewer.js";
import { topicGeneratorNode } from "./nodes/topic-generator.js";
import { requirementClarificationNode } from "./nodes/clarification.js";
import { setPrismaContext } from "../core/prisma-context.js";
import { PrismaCheckpointer } from "./checkpointer.js";
import { PrismaClient, ReviewStage } from "@prisma/client";
import { GenerationStatus } from "@prisma/client";
import { OutlineReviewResult } from "./schemas/reviewer.js";
import { logger } from "../core/logger.js";
import { traceable } from "langsmith/traceable";

// Reducer function for revision attempts
function mergeRevisionAttempts(
  left: Record<string, number>,
  right: Record<string, number>,
): Record<string, number> {
  return { ...left, ...right };
}

// Reducer function for status
function replaceStatus(
  left: GenerationStatus,
  right: GenerationStatus,
): GenerationStatus {
  return right;
}

// Reducer function for review result
function mergeReviewResult(
  left: OutlineReviewResult | undefined,
  right: OutlineReviewResult | undefined,
): OutlineReviewResult | undefined {
  return right ?? left;
}

// Reducer for writing phase
function replaceWritingPhase(
  left: WritingPhase | undefined,
  right: WritingPhase | undefined,
): WritingPhase | undefined {
  return right;
}

// Reducer for section index
function replaceSectionIndex(
  left: number | undefined,
  right: number | undefined,
): number | undefined {
  // 如果right显式设置为undefined，尊重这个值
  // 否则保留left
  return right !== undefined ? right : left;
}

// Requirement clarification 后的路由函数
export function routeAfterClarification(state: TutorialGenState): string {
  // 如果 scheme 已选，直接到 research
  if (state.selectedScheme) {
    return "research";
  }
  // 如果有待审核项（问题或方案），去 humanReview
  if (state.pendingReviewId) {
    return "humanReview";
  }
  // 没有 skillDescription 或其他情况，跳过澄清直接去 research
  return "research";
}

// research 节点后的路由函数
export function routeAfterResearch(state: TutorialGenState): string {
  // 如果 research 已经 approved（幂等性跳过），直接到 planner
  if (state.status === GenerationStatus.PLANNING) {
    logger.info({ status: state.status }, "Routing to planner (research approved)");
    return "planner";
  }
  // 正常的 research 完成会生成 review，进入 humanReview
  logger.info("Routing to humanReview");
  return "humanReview";
}

// 人工审核后的路由函数
export function routeAfterHumanReview(state: TutorialGenState): string {
  logger.info({
    currentReviewStage: state.currentReviewStage,
    status: state.status,
    hasAnswers: !!state.clarificationAnswers && Object.keys(state.clarificationAnswers).length > 0,
    hasSchemes: !!state.proposedSchemes,
    hasSelectedScheme: !!state.selectedScheme,
  }, "routeAfterHumanReview called");

  // 如果状态是 GENERATING_EXERCISES，路由到 exerciseGenerator（重新生成练习题）
  if (state.status === GenerationStatus.GENERATING_EXERCISES) {
    logger.info("Routing to exerciseGenerator (GENERATING_EXERCISES)");
    return "exerciseGenerator";
  }

  // 根据当前审核阶段决定下一步
  switch (state.currentReviewStage) {
    case ReviewStage.RESEARCH_REVIEW:
      logger.info("Routing to planner (RESEARCH_REVIEW)");
      return "planner";
    case ReviewStage.OUTLINE_REVIEW:
      logger.info("Routing to writer (OUTLINE_REVIEW)");
      return "writer";
    case ReviewStage.CHAPTER_REVIEW:
      logger.info("Routing to writer (CHAPTER_REVIEW)");
      return "writer";
    case ReviewStage.EXERCISE_REVIEW:
      logger.info("Routing to END (EXERCISE_REVIEW)");
      return END;
    case ReviewStage.REQUIREMENT_CLARIFICATION:
      logger.info("Routing to requirementClarification (REQUIREMENT_CLARIFICATION)");
      return "requirementClarification";
    default:
      // 如果没有明确的阶段，根据状态决定
      logger.info("No explicit stage, using default routing logic");
      if (state.status === GenerationStatus.PLANNING) {
        logger.info("Routing to planner (status=PLANNING)");
        return "planner";
      }
      if (state.status === GenerationStatus.RESEARCHING) {
        logger.info("Routing to research (status=RESEARCHING)");
        return "research";
      }
      if (state.status === GenerationStatus.WRITING) {
        logger.info("Routing to writer (status=WRITING)");
        return "writer";
      }
      if (state.status === GenerationStatus.VALIDATING) {
        logger.info("Routing to validator (status=VALIDATING)");
        return "validator";
      }
      // 需求澄清阶段：有回答但没有方案，继续到 clarification 节点生成方案
      if (
        state.clarificationAnswers &&
        Object.keys(state.clarificationAnswers).length > 0 &&
        !state.proposedSchemes
      ) {
        logger.info("Routing to requirementClarification (has answers, no schemes)");
        return "requirementClarification";
      }
      // 需求澄清阶段：已选择方案，进入 research
      if (state.selectedScheme) {
        logger.info("Routing to research (has selectedScheme)");
        return "research";
      }
      logger.info("Routing to END (default)");
      return END;
  }
}

const TutorialState = Annotation.Root({
  generationId: Annotation<string>(),
  topic: Annotation<string>(),
  targetAudience: Annotation<string | undefined>(),
  skillDescription: Annotation<string | undefined>(),
  clarificationQuestions: Annotation<ClarificationQuestion[] | undefined>(),
  clarificationAnswers: Annotation<Record<string, string> | undefined>(),
  proposedSchemes: Annotation<TutorialScheme[] | undefined>(),
  selectedScheme: Annotation<TutorialScheme | undefined>(),
  clarificationAttempts: Annotation<number | undefined>(),
  currentChapterIndex: Annotation<number>({
    reducer: (_left, right) => right,
    default: () => 0,
  }),
  status: Annotation<GenerationStatus>({
    reducer: replaceStatus,
    default: () => GenerationStatus.RESEARCHING,
  }),
  revisionAttempts: Annotation<Record<string, number>>({
    reducer: mergeRevisionAttempts,
    default: () => ({}),
  }),
  reviewResult: Annotation<OutlineReviewResult | undefined>({
    reducer: mergeReviewResult,
    default: () => undefined,
  }),
  finalStatus: Annotation<GenerationStatus | undefined>(),
  writingPhase: Annotation<WritingPhase | undefined>({
    reducer: replaceWritingPhase,
    default: () => undefined,
  }),
  currentSectionIndex: Annotation<number | undefined>({
    reducer: replaceSectionIndex,
    default: () => undefined,
  }),
  // 人工审核相关字段
  currentReviewStage: Annotation<ReviewStage | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  pendingReviewId: Annotation<string | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  reviewFeedback: Annotation<string | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  researchApproved: Annotation<boolean | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  outlineApproved: Annotation<boolean | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  chaptersApproved: Annotation<boolean | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  exercisesApproved: Annotation<boolean | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
});

export function createTutorialGraph(prisma: PrismaClient) {
  // 设置全局 Prisma 上下文
  setPrismaContext(prisma);

  const checkpointer = new PrismaCheckpointer(prisma);

  const workflow = new StateGraph(TutorialState)
    .addNode("generateTopic", topicGeneratorNode)
    .addNode("requirementClarification", requirementClarificationNode)
    .addNode("research", researchNode)
    .addNode("planner", plannerNode)
    .addNode("plannerReviewer", plannerReviewerNode)
    .addNode("writer", writerNode)
    .addNode("validator", validatorNode)
    .addNode("exerciseGenerator", exerciseGeneratorNode)
    .addNode("humanReview", humanReviewNode)
    .addEdge(START, "generateTopic")
    .addEdge("generateTopic", "requirementClarification")
    .addConditionalEdges("requirementClarification", routeAfterClarification)
    .addConditionalEdges("research", routeAfterResearch)
    .addConditionalEdges("humanReview", routeAfterHumanReview)
    .addEdge("planner", "plannerReviewer")
    .addConditionalEdges("plannerReviewer", shouldContinueReview, {
      approve: "writer",
      humanReview: "humanReview",
    })
    .addConditionalEdges("writer", shouldContinueWriting, {
      plan: "planner",
      outline: "writer",
      expanding: "writer",
      merging: "writer",
      write: "writer",
      validatingChapter: "validator",
      validate: "validator",
      humanReview: "humanReview",
    })
    .addConditionalEdges("validator", shouldContinueValidating, {
      revise: "writer",
      finish: "humanReview",
      generateExercises: "exerciseGenerator",
    })
    .addEdge("exerciseGenerator", "humanReview");

  return workflow.compile({ checkpointer });
}

export type CompiledTutorialGraph = ReturnType<typeof createTutorialGraph>;

export function createTracedTutorialGraph(prisma: PrismaClient): CompiledTutorialGraph {
  const graph = createTutorialGraph(prisma);

  const tracedInvoke = traceable(
    async (state: TutorialGenState, config?: { configurable?: { thread_id?: string } }) => {
      return graph.invoke(state, config);
    },
    {
      name: 'tutorial-generation',
      run_type: 'chain',
      metadata: {
        graph_type: 'tutorial',
      },
    }
  );

  return {
    ...graph,
    invoke: tracedInvoke,
  } as CompiledTutorialGraph;
}

export { createInitialState };
export type { TutorialGenState };
