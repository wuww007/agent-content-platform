/**
 * Database helpers for fullstack e2e tests.
 *
 * These helpers connect to the TEST_DATABASE_URL to:
 * - Set up preconditions (create generations directly in DB)
 * - Verify outcomes (check final DB state)
 */

import { getTestPrisma } from './db-setup';
import type { GenerationStatus, ReviewStage } from '@prisma/client';

export type { GenerationStatus, ReviewStage };

/**
 * Create a generation record directly in the test DB.
 * Used to set up preconditions for e2e tests.
 */
export async function createGenerationInDb(data: {
  id?: string;
  topic?: string;
  targetAudience?: string;
  skillDescription?: string;
  status?: GenerationStatus;
  currentReviewStage?: ReviewStage | null;
  clarificationQuestions?: unknown | null;
  clarificationAnswers?: Record<string, string> | null;
  proposedSchemes?: unknown | null;
  selectedScheme?: unknown | null;
}) {
  const prisma = getTestPrisma();
  const id = data.id || `gen-e2e-${Date.now()}`;

  return prisma.tutorialGeneration.create({
    data: {
      id,
      topic: data.topic || 'Test React Course',
      targetAudience: data.targetAudience || 'beginner developers',
      skillDescription:
        data.skillDescription ||
        'Learn React from scratch and build real applications',
      status: data.status || 'RESEARCHING',
      currentReviewStage: data.currentReviewStage,
      clarificationQuestions: data.clarificationQuestions as any,
      clarificationAnswers: data.clarificationAnswers as any,
      proposedSchemes: data.proposedSchemes as any,
      selectedScheme: data.selectedScheme as any,
    },
  });
}

/**
 * Get a generation record by ID.
 */
export async function getGenerationFromDb(id: string) {
  const prisma = getTestPrisma();
  return prisma.tutorialGeneration.findUnique({
    where: { id },
    include: {
      chapters: true,
      reviews: true,
    },
  });
}

/**
 * Poll until a generation reaches a target status or times out.
 * Used to wait for the async worker to process a job.
 */
export async function waitForGenerationStatus(
  id: string,
  targetStatus: GenerationStatus,
  { timeoutMs = 60000, intervalMs = 2000 } = {}
): Promise<{ status: GenerationStatus; reachedTarget: boolean }> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const generation = await getGenerationFromDb(id);
    if (!generation) {
      throw new Error(`Generation ${id} not found`);
    }

    if (generation.status === targetStatus) {
      return { status: generation.status, reachedTarget: true };
    }

    // If we've reached a terminal state that isn't our target, fail
    const terminalStatuses: GenerationStatus[] = [
      'APPROVED',
      'REJECTED',
      'FAILED',
    ];
    if (terminalStatuses.includes(generation.status)) {
      return { status: generation.status, reachedTarget: false };
    }

    await sleep(intervalMs);
  }

  const finalGen = await getGenerationFromDb(id);
  return { status: finalGen?.status || ('UNKNOWN' as GenerationStatus), reachedTarget: false };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Delete a generation and all related records.
 */
export async function deleteGenerationFromDb(id: string) {
  const prisma = getTestPrisma();
  await prisma.$transaction([
    prisma.generationReview.deleteMany({ where: { generationId: id } }),
    prisma.chapter.deleteMany({ where: { generationId: id } }),
    prisma.searchResult.deleteMany({ where: { generationId: id } }),
    prisma.langGraphCheckpoint.deleteMany({ where: { threadId: id } }),
    prisma.tutorialGeneration.delete({ where: { id } }),
  ]);
}
