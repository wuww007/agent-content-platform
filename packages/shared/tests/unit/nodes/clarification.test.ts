import { describe, it, expect, vi, beforeEach } from 'vitest';
import { requirementClarificationNode } from '../../../src/agents/nodes/clarification.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import { TutorialGenState } from '../../../src/agents/state.js';

const mockQuestionsInvoke = vi.hoisted(() => vi.fn());
const mockSchemesInvoke = vi.hoisted(() => vi.fn());

vi.mock('../../../src/core/llm-tools.js', () => ({
  createGLMClarificationQuestionsLLM: vi.fn().mockReturnValue({
    invoke: mockQuestionsInvoke,
  }),
  createGLMSchemesLLM: vi.fn().mockReturnValue({
    invoke: mockSchemesInvoke,
  }),
}));

describe('requirementClarificationNode', () => {
  const mockGenerationId = 'gen-123';

  const baseState: TutorialGenState = {
    generationId: mockGenerationId,
    topic: 'React Tutorial',
    targetAudience: 'beginner',
    currentChapterIndex: 0,
    status: GenerationStatus.PLANNING,
    revisionAttempts: {},
  };

  const mockQuestions = [
    { id: 'q1', text: 'Difficulty?', type: 'single_choice', options: [{ value: 'beginner', label: 'Beginner' }] },
    { id: 'q2', text: 'Use case?', type: 'text', options: [] },
  ];

  const mockSchemes = [
    { id: 's1', title: 'Basic React', description: 'For beginners', targetAudience: 'beginner', learningObjectives: ['basics'], estimatedDuration: '5h', prerequisites: [], searchKeywords: ['react'] },
  ];

  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();

    prismaMock.generationReview.create.mockResolvedValue({ id: 'review-1' } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: mockGenerationId } as any);
    prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
      skillDescription: 'React',
      targetAudience: 'beginner',
      clarificationQuestions: null,
      clarificationAnswers: null,
      proposedSchemes: null,
      selectedScheme: null,
      clarificationAttempts: 0,
    } as any);

    mockQuestionsInvoke.mockResolvedValue({ questions: mockQuestions });
    mockSchemesInvoke.mockResolvedValue({ schemes: mockSchemes });
  });

  describe('状态流转', () => {
    it('无问题时应生成澄清问题', async () => {
      const result = await requirementClarificationNode(baseState);

      expect(mockQuestionsInvoke).toHaveBeenCalled();
      expect(result.clarificationQuestions).toEqual(mockQuestions);
      expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
      expect(result.currentReviewStage).toBe(ReviewStage.REQUIREMENT_CLARIFICATION);
    });

    it('有问题无回答时应返回等待回答状态', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        skillDescription: 'React',
        targetAudience: 'beginner',
        clarificationQuestions: mockQuestions,
        clarificationAnswers: null,
        proposedSchemes: null,
        selectedScheme: null,
      } as any);

      const result = await requirementClarificationNode(baseState);

      expect(mockQuestionsInvoke).not.toHaveBeenCalled();
      expect(result.clarificationQuestions).toEqual(mockQuestions);
      expect(result.status).toBeUndefined();
    });

    it('有回答无方案时应生成教程方案', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        skillDescription: 'React',
        targetAudience: 'beginner',
        clarificationQuestions: mockQuestions,
        clarificationAnswers: { q1: 'beginner' },
        proposedSchemes: null,
        selectedScheme: null,
      } as any);

      const result = await requirementClarificationNode(baseState);

      expect(mockSchemesInvoke).toHaveBeenCalled();
      expect(result.proposedSchemes).toEqual(mockSchemes);
      expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
    });

    it('有方案无选择时应返回等待选择状态', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        skillDescription: 'React',
        targetAudience: 'beginner',
        clarificationQuestions: mockQuestions,
        clarificationAnswers: { q1: 'beginner' },
        proposedSchemes: mockSchemes,
        selectedScheme: null,
      } as any);

      const result = await requirementClarificationNode(baseState);

      expect(mockSchemesInvoke).not.toHaveBeenCalled();
      expect(result.proposedSchemes).toEqual(mockSchemes);
    });

    it('已选择方案时应直接返回选择', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        skillDescription: 'React',
        targetAudience: 'beginner',
        clarificationQuestions: mockQuestions,
        clarificationAnswers: { q1: 'beginner' },
        proposedSchemes: mockSchemes,
        selectedScheme: mockSchemes[0],
      } as any);

      const result = await requirementClarificationNode(baseState);

      expect(result.selectedScheme).toEqual(mockSchemes[0]);
    });

    it('无 skillDescription 时应跳过', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        skillDescription: null,
        targetAudience: 'beginner',
      } as any);

      const result = await requirementClarificationNode(baseState);
      expect(result).toEqual({});
    });
  });

  describe('generateQuestions 重试逻辑', () => {
    it('LLM 失败 3 次后应使用默认问题', async () => {
      mockQuestionsInvoke.mockRejectedValue(new Error('GLM error'));

      const result = await requirementClarificationNode(baseState);

      expect(mockQuestionsInvoke).toHaveBeenCalledTimes(3);
      expect(result.clarificationQuestions).toBeDefined();
      expect(result.clarificationQuestions!.length).toBeGreaterThanOrEqual(1);
    });

    it('LLM 第 2 次成功时应返回结果', async () => {
      mockQuestionsInvoke
        .mockRejectedValueOnce(new Error('fail 1'))
        .mockResolvedValueOnce({ questions: mockQuestions });

      const result = await requirementClarificationNode(baseState);

      expect(mockQuestionsInvoke).toHaveBeenCalledTimes(2);
      expect(result.clarificationQuestions).toEqual(mockQuestions);
    });
  });

  describe('generateSchemes 重试逻辑', () => {
    it('LLM 失败 3 次后应使用回退方案', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        skillDescription: 'React',
        targetAudience: 'beginner',
        clarificationQuestions: mockQuestions,
        clarificationAnswers: { q1: 'beginner' },
        proposedSchemes: null,
        selectedScheme: null,
        clarificationAttempts: 0,
      } as any);

      mockSchemesInvoke.mockRejectedValue(new Error('GLM error'));

      const result = await requirementClarificationNode(baseState);

      expect(mockSchemesInvoke).toHaveBeenCalledTimes(3);
      expect(result.proposedSchemes).toBeDefined();
      expect(result.proposedSchemes!.length).toBe(1);
      expect(result.proposedSchemes![0].id).toBeDefined();
    });
  });

  describe('生成次数限制', () => {
    it('超过 3 次尝试时仍应继续生成', async () => {
      prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
        skillDescription: 'React',
        targetAudience: 'beginner',
        clarificationQuestions: mockQuestions,
        clarificationAnswers: { q1: 'beginner' },
        proposedSchemes: null,
        selectedScheme: null,
        clarificationAttempts: 5,
      } as any);

      const result = await requirementClarificationNode(baseState);

      expect(result.proposedSchemes).toEqual(mockSchemes);
    });
  });

  describe('无 Prisma context', () => {
    it('应抛出错误', async () => {
      setPrismaContext(null as any);
      await expect(requirementClarificationNode(baseState)).rejects.toThrow('Prisma client not set');
    });
  });
});
