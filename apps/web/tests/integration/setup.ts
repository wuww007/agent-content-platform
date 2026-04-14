import { vi } from 'vitest';
import {
  setupIntegrationTests,
  teardownIntegrationTests,
  cleanDatabase,
} from '@agent/shared/tests/integration/setup';

// Ensure test DB URL is set before any imports
process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://user:password@localhost:5432/agent_content_platform_test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

// Mock BullMQ Queue globally for all web integration tests
vi.mock('bullmq', () => {
  const mockAdd = vi.fn().mockResolvedValue({ id: 'mock-job-id' });
  const mockGetJob = vi.fn().mockResolvedValue(null);
  return {
    Queue: vi.fn().mockImplementation(function Queue() {
      return {
        add: mockAdd,
        getJob: mockGetJob,
        getWaitingCount: vi.fn().mockResolvedValue(0),
        getActiveCount: vi.fn().mockResolvedValue(0),
        getCompletedCount: vi.fn().mockResolvedValue(0),
        getFailedCount: vi.fn().mockResolvedValue(0),
        getDelayedCount: vi.fn().mockResolvedValue(0),
        waitUntilReady: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      };
    }),
    Job: vi.fn(),
  };
});

export { cleanDatabase } from '@agent/shared/tests/integration/setup';

export async function setupWebIntegrationTests() {
  await setupIntegrationTests();
}

export async function teardownWebIntegrationTests() {
  await teardownIntegrationTests();
}
