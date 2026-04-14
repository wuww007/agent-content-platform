import { test, expect } from '@playwright/test';
import { prisma } from '@agent/shared/db';
import { e2eTestIds } from '../utils/db-seed';

async function getReviewIdByGeneration(generationId: string): Promise<string | null> {
  const review = await prisma.generationReview.findFirst({
    where: { generationId },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  return review?.id ?? null;
}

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
