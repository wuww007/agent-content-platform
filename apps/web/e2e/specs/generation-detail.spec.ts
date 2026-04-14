import { test, expect } from '@playwright/test';
import { mockWorkerHealthy, mockGenerationStatus } from '../utils/mock-api';
import {
  createGeneration,
  createClarificationQuestion,
  createScheme,
  createChapter,
  createSearchResult,
} from '../fixtures/generation-factories';

const genId = 'gen-e2e-1';

test.beforeEach(async ({ page }) => {
  await mockWorkerHealthy(page, 2);
});

test('generation detail - researching', async ({ page }) => {
  await mockGenerationStatus(
    page,
    genId,
    createGeneration({
      id: genId,
      status: 'RESEARCHING',
      totalChapterCount: 5,
      readyChapterCount: 2,
    })
  );
  await page.goto(`/generations/${genId}`);
  await expect(page).toHaveScreenshot('detail-researching.png');
});

test('generation detail - requirement clarification with questions', async ({ page }) => {
  await mockGenerationStatus(
    page,
    genId,
    createGeneration({
      id: genId,
      status: 'PENDING_REVIEW',
      currentReviewStage: 'REQUIREMENT_CLARIFICATION',
      clarificationQuestions: [
        createClarificationQuestion(),
        {
          ...createClarificationQuestion(),
          id: 'q2',
          text: '你的学习目标是什么？',
          type: 'text',
        },
      ],
    })
  );
  await page.goto(`/generations/${genId}`);
  await expect(page).toHaveScreenshot('detail-clarification-questions.png');
});

test('generation detail - requirement clarification with schemes', async ({ page }) => {
  await mockGenerationStatus(
    page,
    genId,
    createGeneration({
      id: genId,
      status: 'PENDING_REVIEW',
      currentReviewStage: 'REQUIREMENT_CLARIFICATION',
      pendingReview: {
        id: 'review-1',
        stage: 'REQUIREMENT_CLARIFICATION',
        reviewData: {
          type: 'schemes',
          schemes: [createScheme(), { ...createScheme(), id: 'scheme-2', title: 'React 进阶实战' }],
        },
        createdAt: '2024-01-15T08:00:00.000Z',
      },
    })
  );
  await page.goto(`/generations/${genId}`);
  await expect(page).toHaveScreenshot('detail-clarification-schemes.png');
});

test('generation detail - research review', async ({ page }) => {
  await mockGenerationStatus(
    page,
    genId,
    createGeneration({
      id: genId,
      status: 'PENDING_REVIEW',
      currentReviewStage: 'RESEARCH_REVIEW',
      pendingReview: {
        id: 'review-1',
        stage: 'RESEARCH_REVIEW',
        reviewData: {
          searchResults: [createSearchResult(), { ...createSearchResult(), title: 'MDN React', url: 'https://developer.mozilla.org', isOfficial: false, domainScore: 88 }],
          totalFound: 10,
        },
        createdAt: '2024-01-15T08:00:00.000Z',
      },
    })
  );
  await page.goto(`/generations/${genId}`);
  await expect(page).toHaveScreenshot('detail-research-review.png');
});

test('generation detail - approved', async ({ page }) => {
  await mockGenerationStatus(
    page,
    genId,
    createGeneration({
      id: genId,
      status: 'APPROVED',
    })
  );
  await page.goto(`/generations/${genId}`);
  await expect(page).toHaveScreenshot('detail-approved.png');
});

test('generation detail - rejected', async ({ page }) => {
  await mockGenerationStatus(
    page,
    genId,
    createGeneration({
      id: genId,
      status: 'REJECTED',
    })
  );
  await page.goto(`/generations/${genId}`);
  await expect(page).toHaveScreenshot('detail-rejected.png');
});

test('generation detail - failed', async ({ page }) => {
  await mockGenerationStatus(
    page,
    genId,
    createGeneration({
      id: genId,
      status: 'FAILED',
    })
  );
  await page.goto(`/generations/${genId}`);
  await expect(page).toHaveScreenshot('detail-failed.png');
});
