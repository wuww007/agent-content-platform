/**
 * Fullstack E2E Smoke Test
 *
 * Verifies the basic fullstack e2e infrastructure works:
 * - Database setup/teardown
 * - Next.js web server starts
 * - Worker server starts with mock LLM
 * - Frontend page loads
 */

import { test, expect } from '@playwright/test';

test.describe('Fullstack E2E Smoke Test', () => {
  test('home page loads', async ({ page }) => {
    await page.goto('/');
    // Verify the page loads with expected content
    await expect(page.getByText('AI 课程生成平台')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('create-course-link')).toBeVisible();
  });

  test('create generation page loads', async ({ page }) => {
    await page.goto('/generations/new');
    // Verify the page loads with form elements visible
    await expect(page.getByTestId('skill-input')).toBeVisible();
    await expect(page.getByTestId('audience-input')).toBeVisible();
  });
});
