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
    // Just verify the page loads without crashing
    await expect(page).toHaveScreenshot('home-page.png', { timeout: 10000 });
  });

  test('create generation page loads', async ({ page }) => {
    await page.goto('/generations/new');
    // Verify the page loads with form elements visible
    await expect(page.getByTestId('skill-input')).toBeVisible();
    await expect(page.getByTestId('audience-input')).toBeVisible();
  });
});
