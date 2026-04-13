import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { setupWebIntegrationTests, teardownWebIntegrationTests, cleanDatabase } from './setup.js';
import { POST } from '../../app/api/review/[id]/[action]/route.js';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, ReviewStage, ReviewAction } from '@prisma/client';
import { Queue } from 'bullmq';

describe('POST /api/review/[id]/submit-review', () => {
  beforeAll(async () => {
    await setupWebIntegrationTests();
  }, 30000);

  afterAll(async () => {
    await teardownWebIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
  });

  it('should approve a pending review and queue resume job', async () => {
    const generation = await prisma.tutorialGeneration.create({
      data: {
        topic: 'React Basics',
        targetAudience: 'beginner',
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.RESEARCH_REVIEW,
      },
    });

    const review = await prisma.generationReview.create({
      data: {
        generationId: generation.id,
        stage: ReviewStage.RESEARCH_REVIEW,
        reviewData: { searchResults: [] },
      },
    });

    const request = new Request(`http://localhost/api/review/${generation.id}/submit-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewId: review.id, action: 'APPROVE', comment: 'Looks good' }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: generation.id, action: 'submit-review' }) });
    expect(response.status).toBe(200);

    const updatedReview = await prisma.generationReview.findUnique({ where: { id: review.id } });
    expect(updatedReview?.action).toBe(ReviewAction.APPROVE);

    const queueInstances = vi.mocked(Queue).mock.results;
    const lastQueue = queueInstances[queueInstances.length - 1]?.value;
    expect(lastQueue?.add).toHaveBeenCalledWith(
      'resume-generation',
      expect.objectContaining({ generationId: generation.id, reviewId: review.id, action: 'APPROVE' }),
      expect.anything()
    );
  });
});
