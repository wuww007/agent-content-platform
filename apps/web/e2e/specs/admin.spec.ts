import { test, expect } from '@playwright/test';
import { e2eTestIds } from '../utils/db-seed';
import { getReviewIdByGeneration } from '../utils/db-helpers';
import { mockAdminReviewAction } from '../utils/mock-api';

test('admin dashboard', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveScreenshot('admin-dashboard.png');
});

test('admin reviews - pending filter', async ({ page }) => {
  await page.goto('/admin/reviews?status=pending');
  await expect(page).toHaveScreenshot('admin-reviews-pending.png');
});

test('admin reviews - completed filter', async ({ page }) => {
  await page.goto('/admin/reviews?status=completed');
  await expect(page).toHaveScreenshot('admin-reviews-completed.png');
});

test('admin reviews - all filter', async ({ page }) => {
  await page.goto('/admin/reviews?status=all');
  await expect(page).toHaveScreenshot('admin-reviews-all.png');
});

test('admin review detail - research review', async ({ page }) => {
  const reviewId = await getReviewIdByGeneration(e2eTestIds.generationResearchReview);
  if (!reviewId) throw new Error('Research review not found');
  await page.goto(`/admin/reviews/${reviewId}`);
  await expect(page).toHaveScreenshot('admin-review-research.png');
});

test('admin review detail - outline review', async ({ page }) => {
  const reviewId = await getReviewIdByGeneration(e2eTestIds.generationOutlineReview);
  if (!reviewId) throw new Error('Outline review not found');
  await page.goto(`/admin/reviews/${reviewId}`);
  await expect(page).toHaveScreenshot('admin-review-outline.png');
});

test('admin review detail - chapter review', async ({ page }) => {
  const reviewId = await getReviewIdByGeneration(e2eTestIds.generationChapterReview);
  if (!reviewId) throw new Error('Chapter review not found');
  await page.goto(`/admin/reviews/${reviewId}`);
  await expect(page).toHaveScreenshot('admin-review-chapter.png');
});

test('admin review detail - exercise review', async ({ page }) => {
  const reviewId = await getReviewIdByGeneration(e2eTestIds.generationExerciseReview);
  if (!reviewId) throw new Error('Exercise review not found');
  await page.goto(`/admin/reviews/${reviewId}`);
  await expect(page).toHaveScreenshot('admin-review-exercise.png');
});

test('admin review detail - processed', async ({ page }) => {
  const reviewId = await getReviewIdByGeneration(e2eTestIds.generationProcessed);
  if (!reviewId) throw new Error('Processed review not found');
  await page.goto(`/admin/reviews/${reviewId}`);
  await expect(page).toHaveScreenshot('admin-review-processed.png');
});

test.describe('interactive', () => {
  test('filter reviews - pending', async ({ page }) => {
    await page.goto('/admin/reviews');
    await page.getByTestId('filter-pending-btn').click();
    await expect(page.getByTestId('filter-pending-btn')).toHaveClass(/bg-blue-600/);
    await expect(page.getByTestId(/^review-item-/).first()).toBeVisible();
  });

  test('filter reviews - completed', async ({ page }) => {
    await page.goto('/admin/reviews');
    await page.getByTestId('filter-completed-btn').click();
    await expect(page.getByTestId('filter-completed-btn')).toHaveClass(/bg-blue-600/);
    await expect(page.getByText('React 前端开发实战课程').first()).toBeVisible();
  });

  test('filter reviews - all', async ({ page }) => {
    await page.goto('/admin/reviews');
    await page.getByTestId('filter-all-btn').click();
    await expect(page.getByTestId('filter-all-btn')).toHaveClass(/bg-blue-600/);
    await expect(page.getByTestId(/^review-item-/).first()).toBeVisible();
  });

  test('admin review detail - approve research review', async ({ page }) => {
    const reviewId = await getReviewIdByGeneration(e2eTestIds.generationResearchReview);
    if (!reviewId) throw new Error('Research review not found');
    await mockAdminReviewAction(page, reviewId, { success: true });
    await page.goto(`/admin/reviews/${reviewId}`);
    await page.getByTestId('admin-approve-btn').click();
    await expect(page).toHaveURL('/admin/reviews');
  });

  test('admin review detail - reject outline review', async ({ page }) => {
    const reviewId = await getReviewIdByGeneration(e2eTestIds.generationOutlineReview);
    if (!reviewId) throw new Error('Outline review not found');
    await mockAdminReviewAction(page, reviewId, { success: true });
    await page.goto(`/admin/reviews/${reviewId}`);
    await page.getByTestId('admin-comment-input').fill('大纲不匹配');
    await page.getByTestId('admin-reject-btn').click();
    await expect(page).toHaveURL('/admin/reviews');
  });

  test('admin review detail - regenerate chapter review', async ({ page }) => {
    const reviewId = await getReviewIdByGeneration(e2eTestIds.generationChapterReview);
    if (!reviewId) throw new Error('Chapter review not found');
    await mockAdminReviewAction(page, reviewId, { success: true });
    await page.goto(`/admin/reviews/${reviewId}`);
    await page.getByTestId('admin-comment-input').fill('内容需要更详细');
    await page.getByTestId('admin-regenerate-btn').click();
    await expect(page).toHaveURL('/admin/reviews');
  });

  test('admin review detail - regenerate exercise review', async ({ page }) => {
    const reviewId = await getReviewIdByGeneration(e2eTestIds.generationExerciseReview);
    if (!reviewId) throw new Error('Exercise review not found');
    await mockAdminReviewAction(page, reviewId, { success: true });
    await page.goto(`/admin/reviews/${reviewId}`);
    await page.getByTestId('admin-comment-input').fill('增加难度');
    await page.getByTestId('admin-regenerate-btn').click();
    await expect(page).toHaveURL('/admin/reviews');
  });

  test('admin processed review - force resume', async ({ page }) => {
    page.on('dialog', dialog => dialog.accept());
    const reviewId = await getReviewIdByGeneration(e2eTestIds.generationProcessed);
    if (!reviewId) throw new Error('Processed review not found');
    await mockAdminReviewAction(page, reviewId, { success: true, message: 'Force resume triggered' });
    await page.goto(`/admin/reviews/${reviewId}`);
    await page.getByTestId('admin-force-resume-btn').click();
    await expect(page).toHaveURL('/admin/reviews');
  });
});
