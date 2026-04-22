import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Job } from 'bullmq';
import { GenerationJobData } from '../src/queue.js';

// Define mock references using vi.hoisted
const mockRefs = vi.hoisted(() => ({
  createTutorialGraph: vi.fn(),
  createInitialState: vi.fn(),
}));

// Mock @agent/shared - factory function
vi.mock('@agent/shared', () => {
  const mockLogger = {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  };

  return {
    logger: mockLogger,
    createTutorialGraph: (...args: any[]) => mockRefs.createTutorialGraph(...args),
    createTracedTutorialGraph: (...args: any[]) => mockRefs.createTutorialGraph(...args),
    createInitialState: (...args: any[]) => mockRefs.createInitialState(...args),
    setPrismaContext: vi.fn(),
    resetModelFactory: vi.fn(),
    GenerationStatus: {
      RESEARCHING: 'RESEARCHING',
      PLANNING: 'PLANNING',
      WRITING: 'WRITING',
      VALIDATING: 'VALIDATING',
      PENDING_REVIEW: 'PENDING_REVIEW',
      FAILED: 'FAILED',
      COMPLETED: 'COMPLETED',
    },
    ReviewStage: {
      RESEARCH_REVIEW: 'RESEARCH_REVIEW',
      PLAN_REVIEW: 'PLAN_REVIEW',
      CONTENT_REVIEW: 'CONTENT_REVIEW',
      REQUIREMENT_CLARIFICATION: 'REQUIREMENT_CLARIFICATION',
    },
  };
});

// Mock prisma
vi.mock('@agent/shared/db', () => {
  const mockPrismaFindUnique = vi.fn();
  const mockPrismaFindMany = vi.fn();
  const mockPrismaUpdate = vi.fn();
  const mockPrismaCreate = vi.fn();
  const mockPrismaCount = vi.fn();
  const mockPrismaLangGraphCheckpointFindUnique = vi.fn();
  const mockPrismaLangGraphCheckpointUpsert = vi.fn();
  const mockPrismaGenerationReviewFindUnique = vi.fn();
  const mockCourseFindUnique = vi.fn();
  const mockChapterUpdateMany = vi.fn();

  return {
    prisma: {
      tutorialGeneration: {
        findUnique: mockPrismaFindUnique,
        findMany: mockPrismaFindMany,
        update: mockPrismaUpdate,
        create: mockPrismaCreate,
        count: mockPrismaCount,
      },
      langGraphCheckpoint: {
        findUnique: mockPrismaLangGraphCheckpointFindUnique,
        upsert: mockPrismaLangGraphCheckpointUpsert,
      },
      generationReview: {
        findUnique: mockPrismaGenerationReviewFindUnique,
      },
      course: {
        findUnique: mockCourseFindUnique,
        update: mockPrismaUpdate,
      },
      chapter: {
        updateMany: mockChapterUpdateMany,
      },
      $transaction: vi.fn((fn) => fn({
        tutorialGeneration: {
          update: mockPrismaUpdate,
          findUnique: mockPrismaFindUnique,
        },
        chapter: { updateMany: mockChapterUpdateMany },
        course: { update: mockPrismaUpdate },
      })),
      $disconnect: vi.fn().mockResolvedValue(undefined),
    },
  };
});

// Mock bullmq
vi.mock('bullmq', () => {
  return {
    Worker: vi.fn(function(this: any) {
      this.on = vi.fn();
      this.close = vi.fn().mockResolvedValue(undefined);
      return this;
    }),
    Queue: vi.fn(function(this: any) {
      this.add = vi.fn();
      this.getJob = vi.fn();
      this.close = vi.fn().mockResolvedValue(undefined);
      return this;
    }),
  };
});

// Import after mocking
import {
  initializeNodePrismaClients,
  restoreFromCheckpoint,
  processJob,
  determineStatusFromState,
  processResumeJob,
  restorePendingJobs,
} from '../src/worker.js';
import { prisma } from '@agent/shared/db';

describe('initializeNodePrismaClients', () => {
  it('should initialize all node prisma clients', () => {
    expect(() => initializeNodePrismaClients()).not.toThrow();
  });
});

describe('restoreFromCheckpoint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return parsed checkpoint state', async () => {
    const mockState = { currentChapterIndex: 5, status: 'WRITING' };
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: JSON.stringify(mockState),
    });

    const result = await restoreFromCheckpoint('gen-123');

    expect(result).toEqual(mockState);
  });

  it('should return null when no checkpoint exists', async () => {
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue(null);

    const result = await restoreFromCheckpoint('gen-123');

    expect(result).toBeNull();
  });

  it('should return null and log error when parsing fails', async () => {
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: 'invalid-json',
    });

    const result = await restoreFromCheckpoint('gen-123');

    expect(result).toBeNull();
  });
});

describe('determineStatusFromState', () => {
  it('should prefer channel_values.finalStatus over everything else', () => {
    const state = {
      channel_values: { finalStatus: 'APPROVED', status: 'WRITING' },
      finalStatus: 'FAILED',
      status: 'VALIDATING',
    };
    expect(determineStatusFromState(state)).toBe('APPROVED');
  });

  it('should prefer channel_values.status when finalStatus is not present', () => {
    const state = {
      channel_values: { status: 'WRITING' },
      finalStatus: 'FAILED',
      status: 'VALIDATING',
    };
    expect(determineStatusFromState(state)).toBe('WRITING');
  });

  it('should prefer top-level finalStatus over top-level status when channel_values is missing', () => {
    const state = { finalStatus: 'APPROVED', status: 'WRITING' };
    expect(determineStatusFromState(state)).toBe('APPROVED');
  });

  it('should use top-level status when channel_values and finalStatus are not present', () => {
    const state = { status: 'WRITING' };
    expect(determineStatusFromState(state)).toBe('WRITING');
  });

  it('should return RESEARCHING when both channel_values and top-level status are missing', () => {
    const state = {};
    expect(determineStatusFromState(state)).toBe('RESEARCHING');
  });

  it('should return RESEARCHING when channel_values exists but has no status fields', () => {
    const state = { channel_values: { currentChapterIndex: 0 } };
    expect(determineStatusFromState(state)).toBe('RESEARCHING');
  });
});

describe('processJob', () => {
  const mockJobData: GenerationJobData = {
    generationId: 'gen-123',
    topic: 'React Hooks',
    skillDescription: 'Frontend development',
  };

  const createMockJob = (data = mockJobData, overrides = {}): Job<GenerationJobData> =>
    ({
      id: 'job-123',
      data,
      ...overrides,
    }) as Job<GenerationJobData>;

  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue(null);
    mockRefs.createInitialState.mockReturnValue({
      generationId: 'gen-123',
      topic: 'React Hooks',
      targetAudience: 'beginner',
    });
  });

  it('should skip job when generation record does not exist', async () => {
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue(null);

    const job = createMockJob();
    await processJob(job);

    expect(prisma.tutorialGeneration.findUnique).toHaveBeenCalledWith({
      where: { id: 'gen-123' },
      select: { id: true, status: true, courseId: true, targetAudience: true },
    });
    expect(mockRefs.createTutorialGraph).not.toHaveBeenCalled();
  });

  it('should process new job normally', async () => {
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({ id: 'gen-123', status: 'PENDING' });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'PENDING_REVIEW',
        currentChapterIndex: 0,
      }),
    });

    const job = createMockJob();
    await processJob(job);

    expect(mockRefs.createTutorialGraph).toHaveBeenCalled();
    expect(prisma.tutorialGeneration.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'gen-123' },
      data: expect.objectContaining({
        threadId: 'gen-123',
      }),
    });
  });

  it('should clear errorMessage on success', async () => {
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({ id: 'gen-123', status: 'PENDING' });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'PENDING_REVIEW',
        currentChapterIndex: 0,
      }),
    });

    const job = createMockJob();
    await processJob(job);

    const updateCalls = (prisma.tutorialGeneration.update as any).mock.calls;
    const successUpdate = updateCalls.find((call: any) => call[0].data.status === 'PENDING_REVIEW');
    expect(successUpdate[0].data.errorMessage).toBeNull();
  });

  it('should resume from checkpoint', async () => {
    const savedState = { currentChapterIndex: 3, status: 'WRITING' };
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({ id: 'gen-123', status: 'WRITING' });
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: JSON.stringify(savedState),
    });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'COMPLETED',
        currentChapterIndex: 3,
      }),
    });

    const job = createMockJob();
    await processJob(job);

    expect(prisma.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-123' },
      data: expect.objectContaining({
        status: 'WRITING',
      }),
    });
  });

  it('should reset course and chapters when checkpoint is PENDING_REVIEW but course is GENERATING', async () => {
    const savedState = { channel_values: { status: 'PENDING_REVIEW', currentReviewStage: 'OUTLINE_REVIEW' } };
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({
      id: 'gen-123',
      status: 'PENDING_REVIEW',
      courseId: 'course-456',
    });
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: JSON.stringify(savedState),
    });
    (prisma.course.findUnique as any).mockResolvedValue({
      aiGenerationStatus: 'GENERATING',
    });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'PENDING_REVIEW',
        currentChapterIndex: 0,
      }),
    });

    const job = createMockJob();
    await processJob(job);

    expect(prisma.course.findUnique).toHaveBeenCalledWith({
      where: { id: 'course-456' },
      select: { aiGenerationStatus: true },
    });
    expect(prisma.$transaction).toHaveBeenCalled();

    const job2 = createMockJob();
    await processJob(job2);
  });

  it('should not reset course when checkpoint and course statuses are consistent', async () => {
    const savedState = { channel_values: { status: 'WRITING' } };
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({
      id: 'gen-123',
      status: 'WRITING',
      courseId: 'course-456',
    });
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: JSON.stringify(savedState),
    });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'COMPLETED',
        currentChapterIndex: 0,
      }),
    });

    const job = createMockJob();
    await processJob(job);

    expect(prisma.course.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('should update FAILED status on error', async () => {
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({ id: 'gen-123', status: 'PENDING' });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockRejectedValue(new Error('Processing failed')),
    });

    const job = createMockJob();
    await expect(processJob(job)).rejects.toThrow('Processing failed');

    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('should handle P2025 error (record deleted)', async () => {
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({ id: 'gen-123', status: 'PENDING' });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockRejectedValue(new Error('Processing failed')),
    });
    (prisma.$transaction as any).mockImplementationOnce(() =>
      Promise.reject({ code: 'P2025' })
    );

    const job = createMockJob();
    // Should not throw on P2025 error, just log and continue
    await expect(processJob(job)).rejects.toThrow('Processing failed');
  });
});

describe('processResumeJob', () => {
  const mockResumeJobData = {
    generationId: 'gen-123',
    reviewId: 'review-456',
    action: 'approved',
  };

  const createMockResumeJob = (data = mockResumeJobData, overrides = {}): Job<typeof mockResumeJobData> =>
    ({
      id: 'job-789',
      data,
      ...overrides,
    }) as Job<typeof mockResumeJobData>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should skip job when generation record does not exist', async () => {
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue(null);

    const job = createMockResumeJob();
    await processResumeJob(job);

    expect(mockRefs.createTutorialGraph).not.toHaveBeenCalled();
  });

  it('should throw error when no checkpoint found', async () => {
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({
      id: 'gen-123',
      status: 'PENDING_REVIEW',
    });
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue(null);

    const job = createMockResumeJob();
    await expect(processResumeJob(job)).rejects.toThrow('No checkpoint found for generation gen-123');
  });

  it('should resume from checkpoint and update clarification data', async () => {
    const savedState = {
      channel_values: {
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
      },
    };
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({
      id: 'gen-123',
      status: 'PENDING_REVIEW',
      clarificationAnswers: ['Answer 1'],
      clarificationQuestions: ['Question 1'],
      proposedSchemes: [{ id: 1 }],
      selectedScheme: 1,
      currentReviewStage: 'CONTENT_REVIEW',
    });
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: JSON.stringify(savedState),
    });
    (prisma.generationReview.findUnique as any).mockResolvedValue({
      stage: 'CONTENT_REVIEW',
    });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'COMPLETED',
        currentChapterIndex: 5,
      }),
    });

    const job = createMockResumeJob();
    await processResumeJob(job);

    expect(prisma.langGraphCheckpoint.upsert).toHaveBeenCalledWith({
      where: { threadId: 'gen-123' },
      create: expect.objectContaining({
        threadId: 'gen-123',
        state: expect.stringContaining('clarificationAnswers'),
      }),
      update: expect.objectContaining({
        state: expect.stringContaining('clarificationAnswers'),
      }),
    });

    expect(prisma.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: 'gen-123' },
      data: expect.objectContaining({
        status: 'COMPLETED',
        currentChapterIndex: 5,
      }),
    });
  });

  it('should clear errorMessage when resuming succeeds', async () => {
    const savedState = {
      channel_values: {
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
      },
    };
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({
      id: 'gen-123',
      status: 'PENDING_REVIEW',
      clarificationAnswers: ['Answer 1'],
      clarificationQuestions: ['Question 1'],
      proposedSchemes: [{ id: 1 }],
      selectedScheme: 1,
      currentReviewStage: 'CONTENT_REVIEW',
    });
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: JSON.stringify(savedState),
    });
    (prisma.generationReview.findUnique as any).mockResolvedValue({
      stage: 'CONTENT_REVIEW',
    });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'PENDING_REVIEW',
        currentChapterIndex: 5,
      }),
    });

    const job = createMockResumeJob();
    await processResumeJob(job);

    const updateCall = (prisma.tutorialGeneration.update as any).mock.calls.find(
      (call: any) => call[0].data.status === 'PENDING_REVIEW'
    );
    expect(updateCall[0].data.errorMessage).toBeNull();
  });

  it('should set pendingReviewId in channel_values', async () => {
    const savedState = {
      channel_values: {},
    };
    (prisma.tutorialGeneration.findUnique as any).mockResolvedValue({
      id: 'gen-123',
      status: 'PENDING_REVIEW',
    });
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue({
      state: JSON.stringify(savedState),
    });
    (prisma.generationReview.findUnique as any).mockResolvedValue({
      stage: 'PLAN_REVIEW',
    });
    mockRefs.createTutorialGraph.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        status: 'COMPLETED',
      }),
    });

    const job = createMockResumeJob();
    await processResumeJob(job);

    expect(prisma.langGraphCheckpoint.upsert).toHaveBeenCalled();
    const upsertCall = (prisma.langGraphCheckpoint.upsert as any).mock.calls[0][0];
    const state = JSON.parse(upsertCall.update.state);
    expect(state.channel_values.pendingReviewId).toBe('review-456');
  });
});

describe('restorePendingJobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should restore all pending jobs', async () => {
    const pendingGenerations = [
      { id: 'gen-1', status: 'RESEARCHING', topic: 'React', targetAudience: 'beginner', skillDescription: null, createdAt: new Date() },
      { id: 'gen-2', status: 'WRITING', topic: 'Vue', targetAudience: 'intermediate', skillDescription: 'Frontend', createdAt: new Date() },
    ];
    (prisma.tutorialGeneration.findMany as any).mockResolvedValue(pendingGenerations);
    (prisma.langGraphCheckpoint.findUnique as any).mockResolvedValue(null);

    await restorePendingJobs();

    expect(prisma.tutorialGeneration.findMany).toHaveBeenCalledWith({
      where: {
        status: {
          in: ['RESEARCHING', 'PLANNING', 'WRITING', 'VALIDATING', 'PENDING_REVIEW'],
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  });

  it('should handle database query errors', async () => {
    (prisma.tutorialGeneration.findMany as any).mockRejectedValue(new Error('DB error'));

    await restorePendingJobs();

    // Should call findMany before error, then complete without throwing
    expect(prisma.tutorialGeneration.findMany).toHaveBeenCalled();
  });
});
