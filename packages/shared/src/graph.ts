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
import { SearchResult, ChapterOutline, ChapterContent, ValidationReport } from './state.js';

// Reducer functions for array fields
function appendArray<T>(left: T[], right: T | T[]): T[] {
  if (Array.isArray(right)) {
    return left.concat(right);
  }
  return left.concat([right]);
}

function mergeRevisionAttempts(left: Record<number, number>, right: Record<number, number>): Record<number, number> {
  return { ...left, ...right };
}

const TutorialState = Annotation.Root({
  topic: Annotation<string>(),
  targetAudience: Annotation<string>(),
  searchResults: Annotation<SearchResult[]>({
    reducer: appendArray,
    default: () => [],
  }),
  outline: Annotation<ChapterOutline[]>({
    reducer: appendArray,
    default: () => [],
  }),
  chapters: Annotation<ChapterContent[]>({
    reducer: appendArray,
    default: () => [],
  }),
  validationReports: Annotation<ValidationReport[]>({
    reducer: appendArray,
    default: () => [],
  }),
  currentChapterIndex: Annotation<number>({
    reducer: (_left, right) => right,
    default: () => 0,
  }),
  revisionAttempts: Annotation<Record<number, number>>({
    reducer: mergeRevisionAttempts,
    default: () => ({}),
  }),
  generationId: Annotation<string | undefined>(),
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
    .addConditionalEdges(
      'writer',
      shouldContinueWriting,
      {
        write: 'writer',
        validate: 'validator',
      }
    )
    .addConditionalEdges(
      'validator',
      shouldContinueValidating,
      {
        revise: 'writer',
        finish: 'humanReview',
      }
    )
    .addEdge('humanReview', END);

  return workflow.compile({ checkpointer, interruptBefore: ['humanReview'] });
}

export { createInitialState };
export type { TutorialGenState };
