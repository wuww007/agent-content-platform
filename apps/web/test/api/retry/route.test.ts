/**
 * @vitest-environment node
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock must be before importing the route module
vi.mock('@agent/shared/db', () => {
  const mockTx = {
    langGraphCheckpoint: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({ id: 'ckpt-1' }),
    },
    searchResult: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    section: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    chapter: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    course: {
      delete: vi.fn().mockResolvedValue({ id: 'course-1' }),
      update: vi.fn().mockResolvedValue({ id: 'course-1' }),
    },
    tutorialGeneration: {
      update: vi.fn().mockResolvedValue({
        id: 'gen-1',
        status: 'WRITING',
        currentChapterIndex: 2,
      }),
    },
  };

  const prisma = {
    tutorialGeneration: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn((fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)),
  };

  return { prisma };
});

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(() => ({
    getJob: vi.fn().mockResolvedValue({
      getState: vi.fn().mockResolvedValue('completed'),
      remove: vi.fn().mockResolvedValue(undefined),
    }),
    add: vi.fn().mockResolvedValue({ id: 'job-1' }),
  })),
}));

vi.mock('@/lib/generation-guard', () => ({
  assertNotGenerating: vi.fn().mockResolvedValue(null),
}));

// Import after mocks
import { POST } from '../../../app/api/retry/[id]/route';
import { prisma } from '@agent/shared/db';

function createRequest(body: object): Request {
  return new Request('http://localhost/api/retry/gen-1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function createContext(params: Record<string, string>) {
  return {
    params: Promise.resolve(params),
  };
}

describe('Retry API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('WRITING restart', () => {
    it('should reset only failed chapter and later ones, preserving completed chapters', async () => {
      const chapters = [
        { id: 'ch-0', order: 0, courseId: 'course-1' },
        { id: 'ch-1', order: 1, courseId: 'course-1' },
        { id: 'ch-2', order: 2, courseId: 'course-1' },
      ];

      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue({
        id: 'gen-1',
        topic: 'React',
        targetAudience: 'beginner',
        skillDescription: null,
        status: 'FAILED',
        currentChapterIndex: 1,
        courseId: 'course-1',
        selectedScheme: null,
        proposedSchemes: null,
        clarificationAnswers: null,
        clarificationQuestions: null,
        course: {
          id: 'course-1',
          chapters,
        },
      } as any);

      let capturedTx: any = null;
      vi.mocked(prisma.$transaction).mockImplementation((fn: any) => {
        const tx = {
          langGraphCheckpoint: {
            deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            create: vi.fn().mockResolvedValue({ id: 'ckpt-1' }),
          },
          searchResult: {
            deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          },
          section: {
            deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          },
          chapter: {
            deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
            findMany: vi.fn().mockResolvedValue(chapters),
          },
          course: {
            delete: vi.fn().mockResolvedValue({ id: 'course-1' }),
            update: vi.fn().mockResolvedValue({ id: 'course-1' }),
          },
          tutorialGeneration: {
            update: vi.fn().mockResolvedValue({
              id: 'gen-1',
              status: 'WRITING',
              currentChapterIndex: 2,
            }),
          },
        };
        capturedTx = tx;
        return fn(tx);
      });

      const request = createRequest({ restartFrom: 'WRITING' });
      const context = createContext({ id: 'gen-1' });

      const response = await POST(request, context);
      expect(response.status).toBe(200);

      // Verify sections deleted for chapters from index 1 onwards
      expect(capturedTx.section.deleteMany).toHaveBeenCalledWith({
        where: { chapterId: { in: ['ch-1', 'ch-2'] } },
      });

      // Verify chapters reset from index 1 onwards
      expect(capturedTx.chapter.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['ch-1', 'ch-2'] } },
        data: { aiGenerationStatus: 'OUTLINE' },
      });

      // Verify currentChapterIndex is preserved
      expect(capturedTx.tutorialGeneration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'WRITING',
            currentChapterIndex: 1,
          }),
        })
      );
    });

    it('should create checkpoint with correct state for resuming', async () => {
      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue({
        id: 'gen-1',
        topic: 'React',
        targetAudience: 'beginner',
        skillDescription: 'Learn React',
        status: 'FAILED',
        currentChapterIndex: 2,
        courseId: 'course-1',
        selectedScheme: { id: 'scheme-1', title: 'Basic' },
        proposedSchemes: [{ id: 'scheme-1', title: 'Basic' }],
        clarificationAnswers: { q1: 'yes' },
        clarificationQuestions: [{ id: 'q1', text: 'Q1' }],
        course: {
          id: 'course-1',
          chapters: [],
        },
      } as any);

      let capturedCheckpoint: any = null;
      let capturedUpdate: any = null;
      vi.mocked(prisma.$transaction).mockImplementation((fn: any) => {
        const tx = {
          langGraphCheckpoint: {
            deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            create: vi.fn().mockImplementation((data: any) => {
              capturedCheckpoint = JSON.parse(data.data.state);
              return Promise.resolve({ id: 'ckpt-1' });
            }),
          },
          searchResult: { deleteMany: vi.fn() },
          section: { deleteMany: vi.fn() },
          chapter: {
            deleteMany: vi.fn(),
            updateMany: vi.fn(),
            findMany: vi.fn().mockResolvedValue([]),
          },
          course: { delete: vi.fn(), update: vi.fn() },
          tutorialGeneration: {
            update: vi.fn().mockImplementation((data: any) => {
              capturedUpdate = data;
              return Promise.resolve({ id: 'gen-1' });
            }),
          },
        };
        return fn(tx);
      });

      const request = createRequest({ restartFrom: 'WRITING' });
      const context = createContext({ id: 'gen-1' });

      const response = await POST(request, context);
      expect(response.status).toBe(200);

      expect(capturedCheckpoint).not.toBeNull();
      expect(capturedCheckpoint.channel_values.status).toBe('WRITING');
      expect(capturedCheckpoint.channel_values.currentChapterIndex).toBe(2);
      expect(capturedCheckpoint.channel_values.researchApproved).toBe(true);
      expect(capturedCheckpoint.channel_values.outlineApproved).toBe(true);
      expect(capturedCheckpoint.channel_values.selectedScheme).toEqual({ id: 'scheme-1', title: 'Basic' });
      expect(capturedCheckpoint.v).toBe(1);
    });
  });

  describe('VALIDATING restart', () => {
    it('should not delete any data and preserve currentChapterIndex', async () => {
      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue({
        id: 'gen-1',
        topic: 'React',
        targetAudience: 'beginner',
        skillDescription: null,
        status: 'FAILED',
        currentChapterIndex: 3,
        courseId: 'course-1',
        selectedScheme: null,
        proposedSchemes: null,
        clarificationAnswers: null,
        clarificationQuestions: null,
        course: {
          id: 'course-1',
          chapters: [],
        },
      } as any);

      let capturedTx: any = null;
      vi.mocked(prisma.$transaction).mockImplementation((fn: any) => {
        const tx = {
          langGraphCheckpoint: {
            deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            create: vi.fn().mockResolvedValue({ id: 'ckpt-1' }),
          },
          searchResult: { deleteMany: vi.fn() },
          section: { deleteMany: vi.fn() },
          chapter: {
            deleteMany: vi.fn(),
            updateMany: vi.fn(),
            findMany: vi.fn().mockResolvedValue([]),
          },
          course: { delete: vi.fn(), update: vi.fn() },
          tutorialGeneration: {
            update: vi.fn().mockResolvedValue({ id: 'gen-1' }),
          },
        };
        capturedTx = tx;
        return fn(tx);
      });

      const request = createRequest({ restartFrom: 'VALIDATING' });
      const context = createContext({ id: 'gen-1' });

      const response = await POST(request, context);
      expect(response.status).toBe(200);

      // Should not delete data
      expect(capturedTx.section.deleteMany).not.toHaveBeenCalled();
      expect(capturedTx.chapter.deleteMany).not.toHaveBeenCalled();
      expect(capturedTx.chapter.updateMany).not.toHaveBeenCalled();
      expect(capturedTx.course.delete).not.toHaveBeenCalled();

      // Should preserve currentChapterIndex
      expect(capturedTx.tutorialGeneration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'VALIDATING',
            currentChapterIndex: 3,
          }),
        })
      );
    });

    it('should clear errorMessage on retry', async () => {
      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue({
        id: 'gen-1',
        topic: 'React',
        targetAudience: 'beginner',
        skillDescription: null,
        status: 'FAILED',
        currentChapterIndex: 3,
        courseId: 'course-1',
        selectedScheme: null,
        proposedSchemes: null,
        clarificationAnswers: null,
        clarificationQuestions: null,
        course: {
          id: 'course-1',
          chapters: [],
        },
      } as any);

      let capturedTx: any = null;
      vi.mocked(prisma.$transaction).mockImplementation((fn: any) => {
        const tx = {
          langGraphCheckpoint: {
            deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            create: vi.fn().mockResolvedValue({ id: 'ckpt-1' }),
          },
          searchResult: { deleteMany: vi.fn() },
          section: { deleteMany: vi.fn() },
          chapter: {
            deleteMany: vi.fn(),
            updateMany: vi.fn(),
            findMany: vi.fn().mockResolvedValue([]),
          },
          course: { delete: vi.fn(), update: vi.fn() },
          tutorialGeneration: {
            update: vi.fn().mockResolvedValue({ id: 'gen-1' }),
          },
        };
        capturedTx = tx;
        return fn(tx);
      });

      const request = createRequest({ restartFrom: 'VALIDATING' });
      const context = createContext({ id: 'gen-1' });

      const response = await POST(request, context);
      expect(response.status).toBe(200);
      expect(capturedTx.tutorialGeneration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            errorMessage: null,
          }),
        })
      );
    });
  });

  describe('RESEARCHING restart', () => {
    it('should clear all data and reset to chapter index 0', async () => {
      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue({
        id: 'gen-1',
        topic: 'React',
        targetAudience: 'beginner',
        skillDescription: null,
        status: 'FAILED',
        currentChapterIndex: 5,
        courseId: 'course-1',
        selectedScheme: null,
        proposedSchemes: null,
        clarificationAnswers: null,
        clarificationQuestions: null,
        course: {
          id: 'course-1',
          chapters: [{ id: 'ch-1', order: 0 }],
        },
      } as any);

      let capturedTx: any = null;
      vi.mocked(prisma.$transaction).mockImplementation((fn: any) => {
        const tx = {
          langGraphCheckpoint: {
            deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            create: vi.fn().mockResolvedValue({ id: 'ckpt-1' }),
          },
          searchResult: { deleteMany: vi.fn() },
          section: { deleteMany: vi.fn() },
          chapter: {
            deleteMany: vi.fn(),
            updateMany: vi.fn(),
            findMany: vi.fn().mockResolvedValue([]),
          },
          course: { delete: vi.fn(), update: vi.fn() },
          tutorialGeneration: {
            update: vi.fn().mockResolvedValue({ id: 'gen-1' }),
          },
        };
        capturedTx = tx;
        return fn(tx);
      });

      const request = createRequest({ restartFrom: 'RESEARCHING' });
      const context = createContext({ id: 'gen-1' });

      const response = await POST(request, context);
      expect(response.status).toBe(200);

      // Should delete search results
      expect(capturedTx.searchResult.deleteMany).toHaveBeenCalledWith({
        where: { generationId: 'gen-1' },
      });

      // Should delete course data
      expect(capturedTx.section.deleteMany).toHaveBeenCalled();
      expect(capturedTx.chapter.deleteMany).toHaveBeenCalled();
      expect(capturedTx.course.delete).toHaveBeenCalled();

      // Should reset currentChapterIndex to 0 and clear courseId
      expect(capturedTx.tutorialGeneration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'RESEARCHING',
            currentChapterIndex: 0,
            courseId: null,
            researchApproved: false,
            outlineApproved: false,
            chaptersApproved: false,
            exercisesApproved: false,
          }),
        })
      );
    });
  });

  describe('Error cases', () => {
    it('should return 400 for non-failed generation', async () => {
      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue({
        id: 'gen-1',
        status: 'WRITING',
        courseId: null,
        course: null,
      } as any);

      const request = createRequest({ restartFrom: 'WRITING' });
      const context = createContext({ id: 'gen-1' });

      const response = await POST(request, context);
      expect(response.status).toBe(400);

      const body = await response.json();
      expect(body.error).toBe('只能重试失败的任务');
    });

    it('should return 404 for non-existent generation', async () => {
      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue(null);

      const request = createRequest({ restartFrom: 'WRITING' });
      const context = createContext({ id: 'non-existent' });

      const response = await POST(request, context);
      expect(response.status).toBe(404);
    });

    it('should return 400 for invalid restartFrom', async () => {
      vi.mocked(prisma.tutorialGeneration.findUnique).mockResolvedValue({
        id: 'gen-1',
        status: 'FAILED',
        courseId: null,
        course: null,
      } as any);

      const request = createRequest({ restartFrom: 'INVALID' });
      const context = createContext({ id: 'gen-1' });

      const response = await POST(request, context);
      expect(response.status).toBe(400);

      const body = await response.json();
      expect(body.error).toBe('无效的重试起始状态');
    });
  });
});
