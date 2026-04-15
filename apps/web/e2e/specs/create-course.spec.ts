import { test, expect } from '@playwright/test';
import {
  mockWorkerHealthy,
  mockWorkerUnhealthy,
  mockGenerateCreate,
} from '../utils/mock-api';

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

test.describe('interactive', () => {
  test('create course - success flow', async ({ page }) => {
    await mockWorkerHealthy(page, 2);
    await mockGenerateCreate(page, {
      generationId: 'gen-new-123',
      status: 'RESEARCHING',
      message: 'Started',
    });

    await page.goto('/generations/new');
    await page.getByTestId('skill-input').fill('Learn React for building dashboards');
    await page.getByTestId('audience-input').fill('frontend developers');
    await page.getByTestId('submit-btn').click();

    await expect(page).toHaveURL('/generations/gen-new-123');
  });

  test('create course - worker down disables submit', async ({ page }) => {
    await mockWorkerUnhealthy(page);

    await page.goto('/generations/new');
    await page.getByTestId('skill-input').fill('Learn React for building dashboards');
    await page.getByTestId('audience-input').fill('frontend developers');

    const submitBtn = page.getByTestId('submit-btn');
    await expect(submitBtn).toBeDisabled();
    await expect(submitBtn).toHaveAttribute('title', 'Worker 未运行，无法创建任务');
  });

  test('create course - form validation errors', async ({ page }) => {
    await mockWorkerHealthy(page, 2);
    await mockGenerateCreate(
      page,
      {
        error: 'Validation failed',
        details: [
          { field: 'skillDescription', message: '技能描述至少需要10个字符' },
        ],
      },
      400
    );

    await page.goto('/generations/new');
    await page.getByTestId('skill-input').fill('short');
    await page.getByTestId('audience-input').fill('devs');
    await page.getByTestId('submit-btn').click();

    await expect(page.getByTestId('toast-message')).toContainText('Validation failed');
  });
});
