import { describe, it, expect, vi, beforeEach } from 'vitest';
import { humanReviewNode } from '../../../src/agents/nodes/human-review.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import { TutorialGenState } from '../../../src/agents/state.js';

vi.mock('../../../src/core/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe('humanReviewNode', () => {
  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
  });

  const baseState: Partial<TutorialGenState> = {
    generationId: 'gen-1',
    pendingReviewId: 'review-1',
    topic: 'React',
    targetAudience: 'beginner',
  };

  it('should return RESEARCHING for SKIP_CLARIFICATION action', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      action: null,
      comment: null,
      reviewData: {
        clarificationAction: 'SKIP_CLARIFICATION',
      },
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode(baseState as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.RESEARCHING);
    expect(result.currentReviewStage).toBeUndefined();
    expect(result.pendingReviewId).toBeUndefined();
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-1' },
      data: { currentReviewId: null },
    });
  });

  it('should return PENDING_REVIEW for CLARIFICATION_ANSWERED action', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      action: null,
      comment: null,
      reviewData: {
        clarificationAction: 'CLARIFICATION_ANSWERED',
      },
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode({
      ...baseState,
      clarificationAnswers: { q1: 'a1' },
    } as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
    expect(result.currentReviewStage).toBeUndefined();
    expect(result.pendingReviewId).toBeUndefined();
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-1' },
      data: { currentReviewId: null },
    });
  });

  it('should clear proposedSchemes for REGENERATE_SCHEMES action', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      action: null,
      comment: null,
      reviewData: {
        clarificationAction: 'REGENERATE_SCHEMES',
      },
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode({
      ...baseState,
      proposedSchemes: [{ id: 's1' } as any],
    } as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
    expect(result.proposedSchemes).toBeUndefined();
    expect(result.reviewFeedback).toBe('Regenerating schemes');
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-1' },
      data: { proposedSchemes: undefined, currentReviewId: null },
    });
  });

  it('should handle standard APPROVE action on RESEARCH_REVIEW', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.RESEARCH_REVIEW,
      action: 'APPROVE',
      comment: 'Good quality',
      reviewData: { totalFound: 5 },
      reviewedBy: 'admin',
      reviewedAt: new Date(),
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode(baseState as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.PLANNING);
    expect(result.researchApproved).toBe(true);
    expect(result.currentReviewStage).toBeUndefined();
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-1' },
      data: expect.objectContaining({
        status: GenerationStatus.PLANNING,
        currentReviewStage: null,
        currentReviewId: null,
        researchApproved: true,
      }),
    });
  });
});
