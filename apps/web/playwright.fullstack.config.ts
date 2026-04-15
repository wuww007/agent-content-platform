/**
 * Fullstack E2E Playwright Config
 *
 * Runs end-to-end tests that cover the full chain:
 *   Browser → Next.js → API Routes → BullMQ Queue → Worker → LangGraph
 *
 * Both Next.js and Worker use:
 *   - The same TEST_DATABASE_URL (separate test DB, isolated from dev data)
 *   - MOCK_LLM=e2e (worker uses mock LLM instead of real Anthropic API)
 *
 * Usage:
 *   npx playwright test --config playwright.fullstack.config.ts
 *   npx playwright test --config playwright.fullstack.config.ts --ui
 */

import { defineConfig, devices } from '@playwright/test';
import path from 'path';

if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(path.resolve(__dirname, '.env'));
  } catch {
    // ignore if .env doesn't exist
  }
}

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://user:password@localhost:5432/agent_content_platform_fullstack_e2e';

export default defineConfig({
  testDir: './e2e-fullstack/specs',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 800 },
  },
  expect: {
    toHaveScreenshot: {
      maxDiffPixels: 100,
      animations: 'disabled',
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  // Start both Next.js and Worker services
  webServer: [
    {
      // Next.js web application
      command: 'npm run dev',
      url: 'http://localhost:3000',
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
      env: {
        __NEXT_DISABLE_OVERLAY: '1',
        DATABASE_URL: TEST_DATABASE_URL,
        NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54321',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
      },
    },
    {
      // Worker process with mock LLM
      command: 'cd ../worker && npx tsx src/e2e-worker.ts',
      url: 'http://localhost:3001/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
      env: {
        DATABASE_URL: TEST_DATABASE_URL,
        TEST_DATABASE_URL,
        // Worker reads MOCK_LLM from env - e2e-worker.ts sets this internally,
        // but we also pass it here for initializeNodePrismaClients check
        MOCK_LLM: 'e2e',
        REDIS_HOST: process.env.REDIS_HOST || 'localhost',
        REDIS_PORT: process.env.REDIS_PORT || '6379',
        WORKER_CONCURRENCY: '2',
        // Worker health check on port 3001
        HEALTH_CHECK_PORT: '3001',
      },
    },
  ],

  globalSetup: './e2e-fullstack/global-setup.mts',
});
