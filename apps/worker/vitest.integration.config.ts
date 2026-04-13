import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    setupFiles: ['./tests/integration/setup.ts'],
    fileParallelism: false,
    pool: 'forks',
    maxWorkers: 1,
  },
  resolve: {
    alias: {
      // Redirect the relative import from planner.ts to our mock
      '../../core/llm-tools.js': path.resolve(__dirname, './tests/mocks/llm-tools.mock.ts'),
    },
  },
});
