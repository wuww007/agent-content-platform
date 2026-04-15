import { test, expect } from '@playwright/test';
import { mockWorkerHealthy, mockGenerationsList } from '../utils/mock-api';

const baseGeneration = {
  id: 'g1',
  topic: 'React 教程',
  targetAudience: 'developers',
  status: 'RESEARCHING',
  createdAt: '2024-01-15T08:00:00.000Z',
  courseId: null,
  chapterCount: 3,
  currentReviewStage: null,
  readyChapterCount: 0,
  totalChapterCount: 3,
  isCourseGenerating: false,
};

test.beforeEach(async ({ page }) => {
  await mockWorkerHealthy(page, 2);
});

test('home page - empty state', async ({ page }) => {
  await mockGenerationsList(page, []);
  await page.goto('/');
  await expect(page).toHaveScreenshot('home-empty.png');
});

test('home page - list state', async ({ page }) => {
  await mockGenerationsList(page, [
    baseGeneration,
    {
      ...baseGeneration,
      id: 'g2',
      topic: 'Vue 教程',
      status: 'FAILED',
    },
  ]);
  await page.goto('/');
  await expect(page).toHaveScreenshot('home-list.png');
});

test.describe('interactive', () => {
  test('navigate to create course page', async ({ page }) => {
    await mockGenerationsList(page, []);
    await page.goto('/');
    await page.getByTestId('create-course-link').click();
    await expect(page).toHaveURL('/generations/new');
  });
});
