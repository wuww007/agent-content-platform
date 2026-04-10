import { vi } from 'vitest';

// Mock environment variables
process.env.ANTHROPIC_API_KEY = 'test-api-key';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';

// Global mocks
global.fetch = vi.fn();

// Mock pino logger
vi.mock('../src/core/logger', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));
