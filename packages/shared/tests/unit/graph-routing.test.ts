import { describe, it, expect } from 'vitest';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import {
  routeAfterResearch,
  routeAfterClarification,
  routeAfterHumanReview,
} from '../../src/agents/graph.js';
import { shouldContinueValidating } from '../../src/agents/nodes/validator.js';
import { END } from '@langchain/langgraph';

describe('Graph Routing Functions', () => {
  describe('routeAfterResearch', () => {
    it('should route to planner when research is already approved (PLANNING)', () => {
      const state = { status: GenerationStatus.PLANNING } as any;
      expect(routeAfterResearch(state)).toBe('planner');
    });

    it('should route to humanReview for normal research completion (PENDING_REVIEW)', () => {
      const state = { status: GenerationStatus.PENDING_REVIEW } as any;
      expect(routeAfterResearch(state)).toBe('humanReview');
    });

    it('should route to humanReview for researching status', () => {
      const state = { status: GenerationStatus.RESEARCHING } as any;
      expect(routeAfterResearch(state)).toBe('humanReview');
    });
  });

  describe('routeAfterClarification', () => {
    it('should route to research when scheme is already selected', () => {
      const state = { selectedScheme: { id: 's1' } } as any;
      expect(routeAfterClarification(state)).toBe('research');
    });

    it('should route to humanReview when there is a pending review', () => {
      const state = { pendingReviewId: 'review-1' } as any;
      expect(routeAfterClarification(state)).toBe('humanReview');
    });

    it('should route to research by default when no scheme or pending review', () => {
      const state = {} as any;
      expect(routeAfterClarification(state)).toBe('research');
    });
  });

  describe('shouldContinueValidating', () => {
    it('should route to writer when status is WRITING', () => {
      const state = { status: GenerationStatus.WRITING } as any;
      expect(shouldContinueValidating(state)).toBe('revise');
    });

    it('should route to exerciseGenerator when status is GENERATING_EXERCISES', () => {
      const state = { status: GenerationStatus.GENERATING_EXERCISES } as any;
      expect(shouldContinueValidating(state)).toBe('generateExercises');
    });

    it('should route to finish (humanReview) by default', () => {
      const state = { status: GenerationStatus.VALIDATING } as any;
      expect(shouldContinueValidating(state)).toBe('finish');
    });
  });

  describe('routeAfterHumanReview', () => {
    it('should route to exerciseGenerator when status is GENERATING_EXERCISES', () => {
      const state = { status: GenerationStatus.GENERATING_EXERCISES } as any;
      expect(routeAfterHumanReview(state)).toBe('exerciseGenerator');
    });

    it('should route to planner from RESEARCH_REVIEW', () => {
      const state = { currentReviewStage: ReviewStage.RESEARCH_REVIEW } as any;
      expect(routeAfterHumanReview(state)).toBe('planner');
    });

    it('should route to writer from OUTLINE_REVIEW', () => {
      const state = { currentReviewStage: ReviewStage.OUTLINE_REVIEW } as any;
      expect(routeAfterHumanReview(state)).toBe('writer');
    });

    it('should route to writer from CHAPTER_REVIEW', () => {
      const state = { currentReviewStage: ReviewStage.CHAPTER_REVIEW } as any;
      expect(routeAfterHumanReview(state)).toBe('writer');
    });

    it('should route to END from EXERCISE_REVIEW', () => {
      const state = { currentReviewStage: ReviewStage.EXERCISE_REVIEW } as any;
      expect(routeAfterHumanReview(state)).toBe(END);
    });

    it('should route to requirementClarification from REQUIREMENT_CLARIFICATION', () => {
      const state = { currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION } as any;
      expect(routeAfterHumanReview(state)).toBe('requirementClarification');
    });

    it('should route to planner when status is PLANNING and no explicit stage', () => {
      const state = { status: GenerationStatus.PLANNING } as any;
      expect(routeAfterHumanReview(state)).toBe('planner');
    });

    it('should route to requirementClarification when has answers but no schemes', () => {
      const state = {
        clarificationAnswers: { q1: 'a1' },
      } as any;
      expect(routeAfterHumanReview(state)).toBe('requirementClarification');
    });

    it('should route to research when selectedScheme exists and no explicit stage', () => {
      const state = {
        selectedScheme: { id: 's1' },
      } as any;
      expect(routeAfterHumanReview(state)).toBe('research');
    });

    it('should route to research when status is RESEARCHING and no explicit stage (SKIP_CLARIFICATION)', () => {
      const state = { status: GenerationStatus.RESEARCHING } as any;
      expect(routeAfterHumanReview(state)).toBe('research');
    });

    it('should route to writer when status is WRITING and no explicit stage', () => {
      const state = { status: GenerationStatus.WRITING } as any;
      expect(routeAfterHumanReview(state)).toBe('writer');
    });

    it('should route to validator when status is VALIDATING and no explicit stage', () => {
      const state = { status: GenerationStatus.VALIDATING } as any;
      expect(routeAfterHumanReview(state)).toBe('validator');
    });

    it('should route to END by default when no status or stage hints', () => {
      const state = {} as any;
      expect(routeAfterHumanReview(state)).toBe(END);
    });
  });
});
