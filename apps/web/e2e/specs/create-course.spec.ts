import { test, expect } from '@playwright/test';
import { mockWorkerHealthy, mockWorkerUnhealthy } from '../utils/mock-api';

test('create course page - worker running', async ({ page }) => {
  await mockWorkerHealthy(page, 2);
  await page.goto('/generations/new');
  await expect(page).toHaveScreenshot('create-course-worker-running.png');
});

test('create course page - worker down', async ({ page }) => {
  await mockWorkerUnhealthy(page);
  await page.goto('/generations/new');
  await expect(page).toHaveScreenshot('create-course-worker-down.png');
});
