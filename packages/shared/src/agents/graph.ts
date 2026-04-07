import { Annotation, StateGraph, START, END } from '@langchain/langgraph';
import { TutorialGenState, createInitialState } from './state.js';
import { researchNode } from './nodes/research.js';
import { plannerNode } from './nodes/planner.js';
import { writerNode, shouldContinueWriting } from './nodes/writer.js';
import { validatorNode, shouldContinueValidating } from './nodes/validator.js';
import { humanReviewNode } from './nodes/human-review.js';
import { PrismaCheckpointer } from './checkpointer.js';
import { PrismaClient } from '@prisma/client';
import { GenerationStatus } from '@prisma/client';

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
  finalStatus: Annotation<GenerationStatus | undefined>(),
});

export function createTutorialGraph(prisma: PrismaClient) {
  const checkpointer = new PrismaCheckpointer(prisma);

  const workflow = new StateGraph(TutorialState)
    .addNode('research', researchNode)
    .addNode('planner', plannerNode)
    .addNode('writer', writerNode)
    .addNode('validator', validatorNode)
    .addNode('humanReview', humanReviewNode)
    .addEdge(START, 'research')
    .addEdge('research', 'planner')
    .addEdge('planner', 'writer')
    .addConditionalEdges('writer', shouldContinueWriting, {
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
