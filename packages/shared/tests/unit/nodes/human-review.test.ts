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

  it('should return selectedScheme for SCHEME_SELECTED action on REQUIREMENT_CLARIFICATION', async () => {
    const selectedScheme = {
      id: 'scheme-1',
      title: '基础方案',
      description: '适合初学者',
      targetAudience: '初学者',
      learningObjectives: ['掌握基础'],
      estimatedDuration: '2小时',
      prerequisites: [],
      searchKeywords: ['React', '前端'],
    };

    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      action: 'APPROVE',
      comment: null,
      reviewData: {
        clarificationAction: 'SCHEME_SELECTED',
        selectedScheme,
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

    expect(result.status).toBe(GenerationStatus.RESEARCHING);
    expect(result.currentReviewStage).toBeUndefined();
    expect(result.pendingReviewId).toBeUndefined();
    expect(result.selectedScheme).toEqual(selectedScheme);
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-1' },
      data: expect.objectContaining({
        status: GenerationStatus.RESEARCHING,
        currentReviewStage: null,
        currentReviewId: null,
        selectedScheme,
      }),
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

  it('should preserve sections and reset to expanding for CHAPTER_REVIEW REGENERATE', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.CHAPTER_REVIEW,
      action: 'REGENERATE',
      comment: '需要更多示例',
      reviewData: {},
      reviewedBy: 'admin',
      reviewedAt: new Date(),
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.chapter.findFirst.mockResolvedValue({
      id: 'ch-1',
      generationId: 'gen-1',
      order: 0,
      courseId: 'course-1',
    } as any);

    prismaMock.section.findMany.mockResolvedValue([
      { id: 'sec-1', chapterId: 'ch-1' },
    ] as any);

    prismaMock.section.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.chapter.update.mockResolvedValue({ id: 'ch-1' } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode({
      ...baseState,
      currentChapterIndex: 0,
    } as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.WRITING);
    expect(result.writingPhase).toBe('expanding');
    expect(result.currentSectionIndex).toBe(0);
    expect(prismaMock.section.updateMany).toHaveBeenCalledWith({
      where: { chapterId: 'ch-1' },
      data: {
        content: '',
        codeBlocks: [],
        status: 'OUTLINED',
      },
    });
    expect(prismaMock.chapter.update).toHaveBeenCalledWith({
      where: { id: 'ch-1' },
      data: {
        content: '',
        aiGenerationStatus: 'GENERATING',
      },
    });
  });

  it('should use chapter updateMany when chapter has no sections on CHAPTER_REVIEW REGENERATE', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.CHAPTER_REVIEW,
      action: 'REGENERATE',
      comment: '需要更多示例',
      reviewData: {},
      reviewedBy: 'admin',
      reviewedAt: new Date(),
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.chapter.findFirst.mockResolvedValue({
      id: 'ch-1',
      generationId: 'gen-1',
      order: 0,
      courseId: 'course-1',
    } as any);

    prismaMock.section.findMany.mockResolvedValue([]);

    prismaMock.chapter.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.chapter.update.mockResolvedValue({ id: 'ch-1' } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode({
      ...baseState,
      currentChapterIndex: 0,
    } as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.WRITING);
    expect(result.writingPhase).toBe('expanding');
    expect(result.currentSectionIndex).toBe(0);
    expect(prismaMock.chapter.updateMany).toHaveBeenCalledWith({
      where: { generationId: 'gen-1', order: 0 },
      data: {
        content: '',
        aiGenerationStatus: 'OUTLINE',
      },
    });
    expect(prismaMock.chapter.update).toHaveBeenCalledWith({
      where: { id: 'ch-1' },
      data: {
        content: '',
        aiGenerationStatus: 'GENERATING',
      },
    });
  });

  it('should approve chapter and move to next chapter', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.CHAPTER_REVIEW,
      action: 'APPROVE',
      comment: 'Good chapter',
      reviewData: {},
      reviewedBy: 'admin',
      reviewedAt: new Date(),
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.chapter.findMany.mockResolvedValue([
      { id: 'ch-1', generationId: 'gen-1', order: 0, courseId: 'course-1' },
      { id: 'ch-2', generationId: 'gen-1', order: 1, courseId: 'course-1' },
    ] as any);

    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode({
      ...baseState,
      currentChapterIndex: 0,
    } as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.WRITING);
    expect(result.currentChapterIndex).toBe(1);
  });

  it('should return REJECTED for REJECT action', async () => {
    prismaMock.generationReview.findUnique.mockResolvedValue({
      id: 'review-1',
      stage: ReviewStage.RESEARCH_REVIEW,
      action: 'REJECT',
      comment: 'Not good enough',
      reviewData: {},
      reviewedBy: 'admin',
      reviewedAt: new Date(),
      createdAt: new Date(),
      generationId: 'gen-1',
      parentReviewId: null,
    } as any);

    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    const result = await humanReviewNode(baseState as TutorialGenState);

    expect(result.status).toBe(GenerationStatus.REJECTED);
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-1' },
      data: expect.objectContaining({
        status: GenerationStatus.REJECTED,
      }),
    });
  });
});
