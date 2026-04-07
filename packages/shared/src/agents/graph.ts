import { Annotation, StateGraph, START, END } from '@langchain/langgraph';
import { TutorialGenState, createInitialState, WritingPhase } from './state.js';
import { researchNode } from './nodes/research.js';
import { plannerNode } from './nodes/planner.js';
import { writerNode, shouldContinueWriting } from './nodes/writer.js';
import { validatorNode, shouldContinueValidating } from './nodes/validator.js';
import { humanReviewNode } from './nodes/human-review.js';
import { plannerReviewerNode, shouldContinueReview } from './nodes/planner-reviewer.js';
import { PrismaCheckpointer } from './checkpointer.js';
import { PrismaClient } from '@prisma/client';
import { GenerationStatus } from '@prisma/client';
import { OutlineReviewResult } from './schemas/reviewer.js';

// Reducer function for revision attempts
function mergeRevisionAttempts(
  left: Record<string, number>,
  right: Record<string, number>
): Record<string, number> {
  return { ...left, ...right };
}

// Reducer function for status
function replaceStatus(left: GenerationStatus, right: GenerationStatus): GenerationStatus {
  return right;
}

// Reducer function for review result
function mergeReviewResult(
  left: OutlineReviewResult | undefined,
  right: OutlineReviewResult | undefined
): OutlineReviewResult | undefined {
  return right ?? left;
}

// Reducer for writing phase
function replaceWritingPhase(
  left: WritingPhase | undefined,
  right: WritingPhase | undefined
): WritingPhase | undefined {
  return right;
}

// Reducer for section index
function replaceSectionIndex(
  left: number | undefined,
  right: number | undefined
): number | undefined {
  // 如果right显式设置为undefined，尊重这个值
  // 否则保留left
  return right !== undefined ? right : left;
}

const TutorialState = Annotation.Root({
  generationId: Annotation<string>(),
  topic: Annotation<string>(),
  targetAudience: Annotation<string>(),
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
});

export function createTutorialGraph(prisma: PrismaClient) {
  const checkpointer = new PrismaCheckpointer(prisma);

  const workflow = new StateGraph(TutorialState)
    .addNode('research', researchNode)
    .addNode('planner', plannerNode)
    .addNode('plannerReviewer', plannerReviewerNode)
    .addNode('writer', writerNode)
    .addNode('validator', validatorNode)
    .addNode('humanReview', humanReviewNode)
    .addEdge(START, 'research')
    .addEdge('research', 'planner')
    .addEdge('planner', 'plannerReviewer')
    .addConditionalEdges('plannerReviewer', shouldContinueReview, {
      approve: 'writer',
      revise: 'planner',
    })
    .addConditionalEdges('writer', shouldContinueWriting, {
      outline: 'writer',
      expanding: 'writer',
      merging: 'writer',
      write: 'writer',
      validate: 'validator',
    })
    .addConditionalEdges('validator', shouldContinueValidating, {
      revise: 'writer',
      finish: 'humanReview',
    })
    .addEdge('humanReview', END);

  return workflow.compile({ checkpointer, interruptBefore: ['humanReview'] });
}

export { createInitialState };
export type { TutorialGenState };
