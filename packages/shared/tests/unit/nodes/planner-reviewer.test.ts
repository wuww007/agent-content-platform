import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  plannerReviewerNode,
  shouldContinueReview,
} from '../../../src/agents/nodes/planner-reviewer.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { GenerationStatus } from '@prisma/client';
import { TutorialGenState } from '../../../src/agents/state.js';

const mockInvoke = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    content: JSON.stringify({
      isValid: true,
      issues: [],
      overallFeedback: 'Looks good',
    }),
  })
);

vi.mock('../../../src/core/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../../src/core/model-factory.js', () => ({
  getModel: vi.fn().mockReturnValue({
    invoke: mockInvoke,
  }),
}));

describe('shouldContinueReview', () => {
  it('should route to humanReview when no reviewResult exists', () => {
    const state = {} as TutorialGenState;
    expect(shouldContinueReview(state)).toBe('humanReview');
  });

  it('should route to approve when reviewResult.isValid is true', () => {
    const state = {
      reviewResult: { isValid: true, issues: [] },
    } as any;
    expect(shouldContinueReview(state)).toBe('approve');
  });

  it('should route to humanReview when there are error-level issues', () => {
    const state = {
      reviewResult: {
        isValid: false,
        issues: [{ severity: 'error', description: 'Missing content' }],
      },
    } as any;
    expect(shouldContinueReview(state)).toBe('humanReview');
  });

  it('should route to approve when there are only warning-level issues', () => {
    const state = {
      reviewResult: {
        isValid: false,
        issues: [{ severity: 'warning', description: 'Could be longer' }],
      },
    } as any;
    expect(shouldContinueReview(state)).toBe('approve');
  });
});

describe('plannerReviewerNode', () => {
  const mockGenerationId = 'gen-123';

  const baseState: TutorialGenState = {
    generationId: mockGenerationId,
    topic: 'React Tutorial',
    targetAudience: 'beginner',
    currentChapterIndex: 0,
    status: GenerationStatus.PLANNING,
    revisionAttempts: {},
  };

  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();
    // Restore default mock behavior after clearAllMocks wipes mockResolvedValueOnce
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        isValid: true,
        issues: [],
        overallFeedback: 'Looks good',
      }),
    });
  });

  it('should skip review when outline is already reviewed and valid', async () => {
    prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
      outlineReviewResult: {
        isValid: true,
        issues: [],
        overallFeedback: 'Already reviewed',
      },
    } as any);
    prismaMock.chapter.findMany.mockResolvedValue([
      {
        id: 'ch-1',
        order: 1,
        title: 'Intro',
        description: 'Desc',
        keyPoints: ['point1'],
        estimatedTime: 10,
      },
    ] as any);

    const result = await plannerReviewerNode(baseState);

    expect(prismaMock.tutorialGeneration.update).not.toHaveBeenCalled();
    expect(result.reviewResult?.isValid).toBe(true);
  });

  it('should advance generation to WRITING when outline is valid', async () => {
    prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
      outlineReviewResult: null,
    } as any);
    prismaMock.chapter.findMany.mockResolvedValue([
      {
        id: 'ch-1',
        order: 1,
        title: 'Intro',
        description: 'Desc',
        keyPoints: ['point1'],
        estimatedTime: 10,
      },
    ] as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: mockGenerationId } as any);

    const result = await plannerReviewerNode(baseState);

    expect(result.reviewResult?.isValid).toBe(true);
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: mockGenerationId },
        data: expect.objectContaining({
          status: GenerationStatus.WRITING,
          currentReviewStage: null,
          currentReviewId: null,
        }),
      })
    );
  });

  it('should return humanReview path when there are errors', async () => {
    mockInvoke.mockImplementation(async () => ({
      content: JSON.stringify({
        isValid: false,
        issues: [
          { type: 'content_missing', severity: 'error', description: 'No content', suggestion: 'Add more content' },
        ],
        overallFeedback: 'Needs work',
      }),
    }));

    prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
      outlineReviewResult: null,
    } as any);
    prismaMock.chapter.findMany.mockResolvedValue([
      {
        id: 'ch-1',
        order: 1,
        title: 'Intro',
        description: 'Desc',
        keyPoints: ['point1'],
        estimatedTime: 10,
      },
    ] as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: mockGenerationId } as any);

    const result = await plannerReviewerNode(baseState);

    expect(result.reviewResult?.isValid).toBe(false);
    // Should NOT advance to WRITING when there are errors
    const writingUpdateCalls = (prismaMock.tutorialGeneration.update as any).mock.calls.filter(
      (call: any[]) => call[0]?.data?.status === GenerationStatus.WRITING
    );
    expect(writingUpdateCalls).toHaveLength(0);
  });
});
