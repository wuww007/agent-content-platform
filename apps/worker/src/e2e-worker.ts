/**
 * E2E Worker Entry Point
 *
 * This is a special worker entry point for fullstack e2e tests.
 * It injects a mock LLM factory BEFORE the worker starts processing,
 * so the LangGraph workflow runs with deterministic mock data
 * instead of calling real Anthropic API.
 *
 * Usage:
 *   cd apps/worker && npx tsx src/e2e-worker.ts
 *
 * Environment variables:
 *   DATABASE_URL      - PostgreSQL connection string
 *   TEST_DATABASE_URL - Same as DATABASE_URL (for Prisma compatibility)
 *   REDIS_HOST       - Redis host (default: localhost)
 *   REDIS_PORT       - Redis port (default: 6379)
 *   WORKER_CONCURRENCY - Worker concurrency (default: 2)
 *   HEALTH_CHECK_PORT  - HTTP health check port (optional)
 *   MOCK_LLM          - Set to 'e2e' to prevent resetModelFactory() being called
 *                       (worker.ts checks this env var in initializeNodePrismaClients)
 */

// Set MOCK_LLM before importing worker - this tells initializeNodePrismaClients
// to skip resetModelFactory(), preserving our injected mock
process.env.MOCK_LLM = 'e2e';

// Set up the mock LLM factory BEFORE importing worker.js
// This must happen before worker.js calls initializeNodePrismaClients()
import { setModelFactory } from '@agent/shared';
import { createE2eModelFactory } from './e2e-llm-mock.js';

setModelFactory(createE2eModelFactory());

console.log('[e2e-worker] Mock LLM factory injected');

// Now import the real worker - initializeNodePrismaClients will NOT reset
// our mock because MOCK_LLM=e2e is set
await import('./worker.js');

console.log('[e2e-worker] Worker module loaded');
