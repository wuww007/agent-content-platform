import { describe, it, expect, vi, beforeEach } from 'vitest';
import { exerciseGeneratorNode } from '../../../src/agents/nodes/exercise-generator.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { GenerationStatus, ReviewStage, ExerciseType } from '@prisma/client';
import { TutorialGenState } from '../../../src/agents/state.js';

const mockInvoke = vi.fn();

vi.mock('../../../src/core/llm-tools.js', () => ({
  createExerciseGeneratorLLM: vi.fn().mockReturnValue({
    invoke: (...args: any[]) => mockInvoke(...args),
  }),
}));

vi.mock('../../../src/core/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe('exerciseGeneratorNode', () => {
  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    mockInvoke.mockReset();
  });

  const baseState: TutorialGenState = {
    generationId: 'gen-1',
    topic: 'React',
    targetAudience: 'beginner',
    status: GenerationStatus.GENERATING_EXERCISES,
    currentChapterIndex: 0,
    revisionAttempts: {},
  };

  const mockChapters = [
    {
      id: 'ch-1',
      order: 1,
      title: 'Chapter 1',
      sections: [
        { id: 'sec-1', order: 1, title: 'Section 1', keyPoints: ['point1'], content: 'Content for section 1' },
      ],
    },
  ];

  const mockExercises = {
    exercises: [
      {
        type: 'quiz',
        question: 'What is React?',
        quizType: 'single_choice',
        options: [{ value: 'A', label: 'A library' }, { value: 'B', label: 'A framework' }],
        correctAnswer: 'A',
        explanation: 'React is a UI library',
        difficulty: 'easy',
      },
      {
        type: 'short_answer',
        question: 'Explain JSX',
        sampleAnswer: 'JSX is a syntax extension',
        keyPoints: ['syntax', 'extension'],
        difficulty: 'medium',
      },
      {
        type: 'quiz',
        question: 'Which hook is for state?',
        quizType: 'multiple_choice',
        options: [
          { value: 'A', label: 'useState' },
          { value: 'B', label: 'useEffect' },
          { value: 'C', label: 'useContext' },
        ],
        correctAnswer: 'A',
        explanation: 'useState manages state',
        difficulty: 'easy',
      },
      {
        type: 'coding',
        question: 'Write a counter',
        language: 'javascript',
        starterCode: 'function Counter() {}',
        solution: 'function Counter() { return <div>0</div>; }',
        hints: ['Use useState'],
        testCases: [
          { input: '', expectedOutput: '0', description: 'renders 0', isHidden: false },
        ],
        difficulty: 'hard',
      },
    ],
  };

  it('should generate exercises for all sections and create review', async () => {
    prismaMock.exercise.count.mockResolvedValue(0);
    prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
    prismaMock.exercise.create.mockResolvedValue({ id: 'ex-1' } as any);
    prismaMock.generationReview.create.mockResolvedValue({ id: 'review-1' } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    mockInvoke.mockResolvedValue(mockExercises);

    const result = await exerciseGeneratorNode(baseState);

    expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
    expect(result.currentReviewStage).toBe(ReviewStage.EXERCISE_REVIEW);
    expect(result.pendingReviewId).toBe('review-1');

    expect(prismaMock.exercise.create).toHaveBeenCalledTimes(4);
    expect(prismaMock.generationReview.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          generationId: 'gen-1',
          stage: ReviewStage.EXERCISE_REVIEW,
        }),
      })
    );
  });

  it('should delete existing exercises before regeneration', async () => {
    prismaMock.exercise.count.mockResolvedValue(2);
    prismaMock.exercise.deleteMany.mockResolvedValue({ count: 2 } as any);
    prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
    prismaMock.exercise.create.mockResolvedValue({ id: 'ex-1' } as any);
    prismaMock.generationReview.create.mockResolvedValue({ id: 'review-1' } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    mockInvoke.mockResolvedValue(mockExercises);

    await exerciseGeneratorNode(baseState);

    expect(prismaMock.exercise.deleteMany).toHaveBeenCalledWith({
      where: { generationId: 'gen-1' },
    });
  });

  it('should retry on LLM failure and succeed', async () => {
    prismaMock.exercise.count.mockResolvedValue(0);
    prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
    prismaMock.exercise.create.mockResolvedValue({ id: 'ex-1' } as any);
    prismaMock.generationReview.create.mockResolvedValue({ id: 'review-1' } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    mockInvoke
      .mockRejectedValueOnce(new Error('LLM timeout'))
      .mockResolvedValueOnce(mockExercises);

    const result = await exerciseGeneratorNode(baseState);

    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(result.status).toBe(GenerationStatus.PENDING_REVIEW);
  });

  it('should throw after max retries exceeded', async () => {
    prismaMock.exercise.count.mockResolvedValue(0);
    prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
    prismaMock.exercise.deleteMany.mockResolvedValue({ count: 0 } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    mockInvoke.mockRejectedValue(new Error('LLM timeout'));

    await expect(exerciseGeneratorNode(baseState)).rejects.toThrow(
      'Failed to generate exercises for section "Section 1"'
    );

    expect(prismaMock.exercise.deleteMany).toHaveBeenCalledWith({
      where: { generationId: 'gen-1' },
    });
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'gen-1' },
        data: expect.objectContaining({
          status: GenerationStatus.FAILED,
        }),
      })
    );
  });

  it('should throw when LLM returns fewer than 3 exercises', async () => {
    prismaMock.exercise.count.mockResolvedValue(0);
    prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
    prismaMock.exercise.deleteMany.mockResolvedValue({ count: 0 } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    mockInvoke.mockResolvedValue({ exercises: [{ type: 'quiz', question: 'Q1' }] });

    await expect(exerciseGeneratorNode(baseState)).rejects.toThrow(
      'generated only 1 exercises, minimum is 3'
    );
  });

  it('should throw when no chapters found', async () => {
    prismaMock.exercise.count.mockResolvedValue(0);
    prismaMock.chapter.findMany.mockResolvedValue([]);

    await expect(exerciseGeneratorNode(baseState)).rejects.toThrow(
      'No chapters found for exercise generation'
    );
  });

  it('should save quiz exercise with correct type', async () => {
    prismaMock.exercise.count.mockResolvedValue(0);
    prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
    prismaMock.exercise.create.mockResolvedValue({ id: 'ex-quiz' } as any);
    prismaMock.generationReview.create.mockResolvedValue({ id: 'review-1' } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

    mockInvoke.mockResolvedValue(mockExercises);

    await exerciseGeneratorNode(baseState);

    const quizCall = prismaMock.exercise.create.mock.calls.find(
      (call: any) => call[0].data.type === ExerciseType.QUIZ
    );
    expect(quizCall).toBeDefined();
  });
});
