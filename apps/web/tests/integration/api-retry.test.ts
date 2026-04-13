import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { setupWebIntegrationTests, teardownWebIntegrationTests, cleanDatabase } from './setup.js';
import { POST } from '../../app/api/retry/[id]/route.js';
import { prisma } from '@agent/shared/db';
import { GenerationStatus } from '@prisma/client';
import { Queue } from 'bullmq';

describe('POST /api/retry/[id]', () => {
  beforeAll(async () => {
    await setupWebIntegrationTests();
  }, 30000);

  afterAll(async () => {
    await teardownWebIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
  });

  it('should restart a failed generation from RESEARCHING', async () => {
    const generation = await prisma.tutorialGeneration.create({
      data: {
        topic: 'React Basics',
        targetAudience: 'beginner',
        status: GenerationStatus.FAILED,
      },
    });

    await prisma.langGraphCheckpoint.create({
      data: { threadId: generation.id, state: '{}' },
    });

    const request = new Request(`http://localhost/api/retry/${generation.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restartFrom: 'RESEARCHING' }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: generation.id }) });
    expect(response.status).toBe(200);

    const updated = await prisma.tutorialGeneration.findUnique({ where: { id: generation.id } });
    expect(updated?.status).toBe(GenerationStatus.RESEARCHING);

    const checkpoint = await prisma.langGraphCheckpoint.findUnique({ where: { threadId: generation.id } });
    expect(checkpoint).toBeNull();
  });
});
