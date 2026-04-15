/**
 * E2E Fullstack Test Database Setup
 *
 * Handles test database creation, migration, and cleanup for the
 * fullstack e2e test suite. Adapted from worker integration test setup.
 *
 * Usage:
 *   import { getTestPrisma, cleanDatabase } from './db-setup';
 */

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// Use the same TEST_DATABASE_URL as global-setup.mts
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://user:password@localhost:5432/agent_content_platform_fullstack_e2e';

// Singleton test Prisma client
let testPrismaInstance: PrismaClient | null = null;
let testPool: Pool | null = null;

export function getTestPrisma(): PrismaClient {
  if (!testPrismaInstance) {
    testPool = new Pool({ connectionString: TEST_DATABASE_URL });
    const testAdapter = new PrismaPg(testPool);
    testPrismaInstance = new PrismaClient({ adapter: testAdapter } as any);
  }
  return testPrismaInstance;
}

/**
 * Clean all tables in dependency order (respecting foreign keys).
 * Called by global-setup.mts — here for use by test helpers.
 */
export async function cleanDatabase(): Promise<void> {
  const prisma = getTestPrisma();
  await prisma.$transaction([
    prisma.section.deleteMany(),
    prisma.searchResult.deleteMany(),
    prisma.generationReview.deleteMany(),
    prisma.chapter.deleteMany(),
    prisma.course.deleteMany(),
    prisma.langGraphCheckpoint.deleteMany(),
    prisma.tutorialGeneration.deleteMany(),
  ]);
}

/**
 * Create a generation record directly in the test DB.
 * Used to set up preconditions for e2e tests.
 */
export async function createGenerationInDb(data: {
  id?: string;
  topic?: string;
  targetAudience?: string;
  skillDescription?: string;
  status?: string;
  currentReviewStage?: string | null;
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
      skillDescription: data.skillDescription || 'Learn React from scratch',
      status: (data.status as any) || 'RESEARCHING',
      currentReviewStage: data.currentReviewStage as any,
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
    include: { chapters: true, reviews: true },
  });
}

/**
 * Poll until a generation reaches a target status or times out.
 */
export async function waitForGenerationStatus(
  id: string,
  targetStatus: string,
  { timeoutMs = 60000, intervalMs = 2000 } = {}
): Promise<{ status: string; reachedTarget: boolean }> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const generation = await getGenerationFromDb(id);
    if (!generation) throw new Error(`Generation ${id} not found`);

    if (generation.status === targetStatus) {
      return { status: generation.status as string, reachedTarget: true };
    }

    const terminalStatuses = ['APPROVED', 'REJECTED', 'FAILED'];
    if (terminalStatuses.includes(generation.status)) {
      return { status: generation.status as string, reachedTarget: false };
    }

    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }

  const finalGen = await getGenerationFromDb(id);
  return { status: finalGen?.status as string || 'UNKNOWN', reachedTarget: false };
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