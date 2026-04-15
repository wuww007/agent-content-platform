import { test, expect } from '@playwright/test';
import {
  mockWorkerHealthy,
  mockGenerationStatus,
  mockGenerationStatusSequence,
  mockClarificationSubmit,
  mockSchemeSelect,
  mockSubmitReview,
  mockRetryTask,
  mockDeleteGeneration,
  mockAdminReviewAction,
} from '../utils/mock-api';
import { getReviewIdByGeneration } from '../utils/db-helpers';
import {
  createGeneration,
  createClarificationQuestion,
  createScheme,
  createSearchResult,
} from '../fixtures/generation-factories';
import { e2eTestIds } from '../utils/db-seed';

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

test.describe('interactive', () => {
  const genId = 'gen-interactive-1';

  test.beforeEach(async ({ page }) => {
    await mockWorkerHealthy(page, 2);
  });

  test('clarification - answer questions and submit', async ({ page }) => {
    const initialState = createGeneration({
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
    });
    const submittedState = createGeneration({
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
      clarificationAnswers: {
        q1: 'yes',
        q2: '掌握 React 开发',
      },
    });

    // Provide multiple initial-state responses to survive React StrictMode
    // double effects and early polling before submission.
    // Provide multiple initial-state responses to survive React StrictMode
    // double effects and early polling before submission.
    await mockGenerationStatusSequence(page, genId, [
      { status: 200, body: initialState },
      { status: 200, body: initialState },
      { status: 200, body: initialState },
      { status: 200, body: initialState },
      { status: 200, body: initialState },
      { status: 200, body: submittedState },
    ]);

    await page.goto(`/generations/${genId}`);
    await page.locator('input[type="radio"][name="q1"][value="yes"]').check();
    await page.getByTestId('question-input-q2').fill('掌握 React 开发');

    await mockClarificationSubmit(page, genId, { success: true });

    await page.getByTestId('submit-clarification-btn').click();
    await expect(page.getByTestId('processing-state')).toBeVisible();
  });

  test('clarification - select scheme and confirm', async ({ page }) => {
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
    await mockSchemeSelect(page, genId, { success: true, message: '方案已选择' });

    await page.goto(`/generations/${genId}`);
    await page.getByText('React 入门到实战').click();
    await page.getByTestId('select-scheme-btn').click();
    await expect(page.getByText('方案已选择')).toBeVisible();
  });

  test('user review - approve action', async ({ page }) => {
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
            searchResults: [createSearchResult()],
            totalFound: 10,
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    await mockSubmitReview(page, genId, { success: true, message: '操作成功' });

    await page.goto(`/generations/${genId}`);
    await page.getByTestId('approve-btn').click();
    await expect(page.getByText('操作成功')).toBeVisible();
  });

  test('user review - reject action', async ({ page }) => {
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
            searchResults: [createSearchResult()],
            totalFound: 10,
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    await mockSubmitReview(page, genId, { success: true, message: '操作成功' });

    await page.goto(`/generations/${genId}`);
    await page.getByTestId('reject-btn').click();
    await expect(page.getByText('操作成功')).toBeVisible();
  });

  test('user review - revise with comment', async ({ page }) => {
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
            searchResults: [createSearchResult()],
            totalFound: 10,
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    await mockSubmitReview(page, genId, { success: true, message: '重新生成任务已创建' });

    await page.goto(`/generations/${genId}`);
    await page.getByTestId('review-comment-input').fill('需要补充更多官方文档');
    await page.getByTestId('restart-from-select').selectOption('PLANNING');
    await page.getByTestId('revise-btn').click();
    await expect(page.getByText('重新生成任务已创建')).toBeVisible();
  });

  test('failed task - retry', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    const failedId = e2eTestIds.generationFailed;
    await mockRetryTask(page, failedId, { success: true, message: '重试成功' });

    await page.goto(`/generations/${failedId}`);
    await page.getByTestId('failed-retry-btn').click();
    await expect(page.getByText('重试成功')).toBeVisible();
  });

  test('failed task - delete task', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    const failedId = e2eTestIds.generationFailed;
    await mockDeleteGeneration(page, failedId, { success: true });

    await page.goto(`/generations/${failedId}`);
    await page.getByTestId('failed-delete-btn').click();
    await expect(page).toHaveURL('/');
  });

  test('force resume stuck approved review', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    const stuckId = e2eTestIds.generationStuckApproved;
    const reviewId = await getReviewIdByGeneration(stuckId);
    expect(reviewId).not.toBeNull();
    await mockAdminReviewAction(page, reviewId!, { success: true, message: '已触发流程继续' });

    await page.goto(`/generations/${stuckId}`);
    await page.getByTestId('force-resume-btn').click();
    await expect(page.getByText('已触发流程继续')).toBeVisible();
  });

  test('retry failed task - 409 conflict', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    const failedId = e2eTestIds.generationFailed;
    await mockRetryTask(page, failedId, { error: '任务正在处理中' }, 409);

    await page.goto(`/generations/${failedId}`);
    await page.getByTestId('failed-retry-btn').click();
    await expect(page.getByText('任务正在处理中')).toBeVisible();
  });
});
