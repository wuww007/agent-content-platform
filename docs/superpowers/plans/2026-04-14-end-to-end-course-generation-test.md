# End-to-End Course Generation Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Web API integration tests and a Worker full-workflow E2E test that covers the complete course generation lifecycle from creation to approved chapters and exercises.

**Architecture:** Web API tests call Next.js route handlers directly with mocked BullMQ Queue and a shared PostgreSQL test DB. Worker E2E test drives the LangGraph workflow via `processJob`/`processResumeJob`, auto-approving every interrupt until the generation reaches `APPROVED`.

**Tech Stack:** Vitest, Next.js App Router route handlers, Prisma, BullMQ (mocked), TypeScript

---

## File Structure

| File | Responsibility |
|------|----------------|
| `apps/web/package.json` | Add `vitest`, `@types/node` devDeps and `test:integration` script |
| `apps/web/vitest.integration.config.ts` | Vitest config for web integration tests (forks pool, include `tests/integration/**/*.test.ts`) |
| `apps/web/tests/integration/setup.ts` | Shared setup: mock BullMQ Queue, connect to test DB via `packages/shared/tests/integration/setup.ts` helpers |
| `apps/web/tests/integration/api-generate.test.ts` | Test `POST /api/generate` creates generation and queues job |
| `apps/web/tests/integration/api-status.test.ts` | Test `GET /api/status/[id]` returns generation detail |
| `apps/web/tests/integration/api-review.test.ts` | Test `POST /api/review/[id]/submit-review` actions |
| `apps/web/tests/integration/api-retry.test.ts` | Test `POST /api/retry/[id]` restarts failed generation |
| `apps/worker/tests/integration/full-workflow.e2e.test.ts` | Single test that drives generation through all stages to `APPROVED` |
| `apps/worker/tests/integration/helpers.ts` | Add `autoApproveLoop` helper |
| `apps/worker/tests/mocks/llm-tools.mock.ts` | Already exists; may extend if exercise-generation mocks are needed |

---

## Task 1: Install Vitest in `apps/web`

**Files:**
- Modify: `apps/web/package.json`

- [ ] **Step 1: Add devDependencies**

```json
{
  "devDependencies": {
    "@tailwindcss/postcss": "^4",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "eslint": "^9",
    "eslint-config-next": "16.2.2",
    "tailwindcss": "^4",
    "typescript": "^5",
    "vitest": "^4.1.4"
  }
}
```

- [ ] **Step 2: Add test script**

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "test:integration": "vitest run --config vitest.integration.config.ts"
  }
}
```

- [ ] **Step 3: Install packages**

Run:
```bash
cd /Users/wuww1/project/agent-content-platform/apps/web && npm install
```

Expected: `vitest` installed under `apps/web/node_modules`.

- [ ] **Step 4: Commit**

```bash
git add apps/web/package.json apps/web/package-lock.json
if [ -f apps/web/package-lock.json ]; then git add apps/web/package-lock.json; fi
git commit -m "chore(web): add vitest for integration tests"
```

---

## Task 2: Create Web Vitest Integration Config

**Files:**
- Create: `apps/web/vitest.integration.config.ts`

- [ ] **Step 1: Write config**

```typescript
import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    exclude: ['tests/unit/**', 'node_modules'],
    fileParallelism: false,
    pool: 'forks',
    maxWorkers: 1,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
  resolve: {
    alias: {
      '@/*': path.resolve(__dirname, './*'),
    },
  },
});
```

- [ ] **Step 2: Verify config loads**

Run:
```bash
cd /Users/wuww1/project/agent-content-platform/apps/web && npx vitest --config vitest.integration.config.ts --run
```

Expected: "No test files found" (or 0 tests since no tests exist yet).

- [ ] **Step 3: Commit**

```bash
git add apps/web/vitest.integration.config.ts
git commit -m "chore(web): add vitest integration config"
```

---

## Task 3: Create Web API Test Setup

**Files:**
- Create: `apps/web/tests/integration/setup.ts`

- [ ] **Step 1: Write setup with BullMQ mock**

```typescript
import { vi } from 'vitest';
import {
  setupIntegrationTests,
  teardownIntegrationTests,
  cleanDatabase,
} from '../../../packages/shared/tests/integration/setup.js';

// Ensure test DB URL is set before any imports
process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://user:password@localhost:5432/agent_content_platform_test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

// Mock BullMQ Queue globally for all web integration tests
vi.mock('bullmq', () => {
  const mockAdd = vi.fn().mockResolvedValue({ id: 'mock-job-id' });
  const mockGetJob = vi.fn().mockResolvedValue(null);
  return {
    Queue: vi.fn().mockImplementation(() => ({
      add: mockAdd,
      getJob: mockGetJob,
      getWaitingCount: vi.fn().mockResolvedValue(0),
      getActiveCount: vi.fn().mockResolvedValue(0),
      getCompletedCount: vi.fn().mockResolvedValue(0),
      getFailedCount: vi.fn().mockResolvedValue(0),
      getDelayedCount: vi.fn().mockResolvedValue(0),
      waitUntilReady: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    })),
    Job: vi.fn(),
  };
});

export { cleanDatabase };

export async function setupWebIntegrationTests() {
  await setupIntegrationTests();
}

export async function teardownWebIntegrationTests() {
  await teardownIntegrationTests();
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/tests/integration/setup.ts
git commit -m "test(web): add integration test setup with bullmq mock"
```

---

## Task 4: Test `POST /api/generate`

**Files:**
- Create: `apps/web/tests/integration/api-generate.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { POST } from '../../app/api/generate/route.js';
import { setupWebIntegrationTests, teardownWebIntegrationTests, cleanDatabase } from './setup.js';
import { prisma } from '@agent/shared/db';

describe('POST /api/generate', () => {
  beforeAll(async () => {
    await setupWebIntegrationTests();
  }, 30000);

  afterAll(async () => {
    await teardownWebIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
    vi.clearAllMocks();
  });

  it('should create a generation and queue a job', async () => {
    const request = new Request('http://localhost/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        skillDescription: 'Learn React for building modern web apps',
        targetAudience: 'frontend beginners',
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(202);

    const data = await response.json();
    expect(data.id).toBeDefined();
    expect(data.status).toBe('RESEARCHING');

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id: data.id },
    });
    expect(generation).not.toBeNull();
    expect(generation?.skillDescription).toBe('Learn React for building modern web apps');
    expect(generation?.targetAudience).toBe('frontend beginners');
  });
});
```

- [ ] **Step 2: Run test and verify failure or pass**

Run:
```bash
cd /Users/wuww1/project/agent-content-platform/apps/web && npx vitest run --config vitest.integration.config.ts tests/integration/api-generate.test.ts
```

Expected: Test passes.

- [ ] **Step 3: Commit**

```bash
git add apps/web/tests/integration/api-generate.test.ts
git commit -m "test(web): add integration test for POST /api/generate"
```

---

## Task 5: Test `GET /api/status/[id]`

**Files:**
- Create: `apps/web/tests/integration/api-status.test.ts`

- [ ] **Step 1: Write test**

```typescript
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { GET } from '../../app/api/status/[id]/route.js';
import { setupWebIntegrationTests, teardownWebIntegrationTests, cleanDatabase } from './setup.js';
import { prisma } from '@agent/shared/db';
import { GenerationStatus } from '@prisma/client';

describe('GET /api/status/[id]', () => {
  beforeAll(async () => {
    await setupWebIntegrationTests();
  }, 30000);

  afterAll(async () => {
    await teardownWebIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
  });

  it('should return generation detail', async () => {
    const generation = await prisma.tutorialGeneration.create({
      data: {
        topic: 'React Basics',
        targetAudience: 'beginner',
        status: GenerationStatus.RESEARCHING,
      },
    });

    const request = new Request(`http://localhost/api/status/${generation.id}`);
    const response = await GET(request, { params: Promise.resolve({ id: generation.id }) });
    expect(response.status).toBe(200);

    const data = await response.json();
    expect(data.id).toBe(generation.id);
    expect(data.topic).toBe('React Basics');
    expect(data.status).toBe('RESEARCHING');
  });

  it('should return 404 for non-existent generation', async () => {
    const request = new Request('http://localhost/api/status/non-existent-id');
    const response = await GET(request, { params: Promise.resolve({ id: 'non-existent-id' }) });
    expect(response.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run test**

Run:
```bash
cd /Users/wuww1/project/agent-content-platform/apps/web && npx vitest run --config vitest.integration.config.ts tests/integration/api-status.test.ts
```

Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/web/tests/integration/api-status.test.ts
git commit -m "test(web): add integration test for GET /api/status/[id]"
```

---

## Task 6: Test `POST /api/review/[id]/submit-review`

**Files:**
- Create: `apps/web/tests/integration/api-review.test.ts`

- [ ] **Step 1: Write test**

```typescript
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { POST } from '../../app/api/review/[id]/[action]/route.js';
import { setupWebIntegrationTests, teardownWebIntegrationTests, cleanDatabase } from './setup.js';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, ReviewStage, ReviewAction } from '@prisma/client';
import { Queue } from 'bullmq';

describe('POST /api/review/[id]/submit-review', () => {
  beforeAll(async () => {
    await setupWebIntegrationTests();
  }, 30000);

  afterAll(async () => {
    await teardownWebIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
    vi.clearAllMocks();
  });

  it('should approve a pending review and queue resume job', async () => {
    const generation = await prisma.tutorialGeneration.create({
      data: {
        topic: 'React Basics',
        targetAudience: 'beginner',
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.RESEARCH_REVIEW,
      },
    });

    const review = await prisma.generationReview.create({
      data: {
        generationId: generation.id,
        stage: ReviewStage.RESEARCH_REVIEW,
        reviewData: { searchResults: [] },
      },
    });

    const request = new Request(`http://localhost/api/review/${generation.id}/submit-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewId: review.id, action: 'APPROVE', comment: 'Looks good' }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: generation.id, action: 'submit-review' }) });
    expect(response.status).toBe(200);

    const updatedReview = await prisma.generationReview.findUnique({ where: { id: review.id } });
    expect(updatedReview?.action).toBe(ReviewAction.APPROVE);

    const queueInstances = vi.mocked(Queue).mock.results;
    const lastQueue = queueInstances[queueInstances.length - 1]?.value;
    expect(lastQueue?.add).toHaveBeenCalledWith(
      'resume-generation',
      expect.objectContaining({ generationId: generation.id, reviewId: review.id, action: 'APPROVE' }),
      expect.anything()
    );
  });
});
```

- [ ] **Step 2: Run test**

Run:
```bash
cd /Users/wuww1/project/agent-content-platform/apps/web && npx vitest run --config vitest.integration.config.ts tests/integration/api-review.test.ts
```

Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/web/tests/integration/api-review.test.ts
git commit -m "test(web): add integration test for POST /api/review submit-review"
```

---

## Task 7: Test `POST /api/retry/[id]`

**Files:**
- Create: `apps/web/tests/integration/api-retry.test.ts`

- [ ] **Step 1: Write test**

```typescript
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { POST } from '../../app/api/retry/[id]/route.js';
import { setupWebIntegrationTests, teardownWebIntegrationTests, cleanDatabase } from './setup.js';
import { prisma } from '@agent/shared/db';
import { GenerationStatus } from '@prisma/client';
import { Queue } from 'bullmq';

describe('POST /api/retry/[id]', () => {
  beforeAll(async () => {
    await setupWebIntegrationTests();
  }, 30000);

  afterAll(async () => {
    await teardownWebIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
    vi.clearAllMocks();
  });

  it('should restart a failed generation from RESEARCHING', async () => {
    const generation = await prisma.tutorialGeneration.create({
      data: {
        topic: 'React Basics',
        targetAudience: 'beginner',
        status: GenerationStatus.FAILED,
      },
    });

    await prisma.langGraphCheckpoint.create({
      data: { threadId: generation.id, state: '{}' },
    });

    const request = new Request(`http://localhost/api/retry/${generation.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restartFrom: 'RESEARCHING' }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: generation.id }) });
    expect(response.status).toBe(200);

    const updated = await prisma.tutorialGeneration.findUnique({ where: { id: generation.id } });
    expect(updated?.status).toBe(GenerationStatus.RESEARCHING);

    const checkpoint = await prisma.langGraphCheckpoint.findUnique({ where: { threadId: generation.id } });
    expect(checkpoint).toBeNull();
  });
});
```

- [ ] **Step 2: Run test**

Run:
```bash
cd /Users/wuww1/project/agent-content-platform/apps/web && npx vitest run --config vitest.integration.config.ts tests/integration/api-retry.test.ts
```

Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/web/tests/integration/api-retry.test.ts
git commit -m "test(web): add integration test for POST /api/retry/[id]"
```

---

## Task 8: Add `autoApproveLoop` Helper in Worker Tests

**Files:**
- Modify: `apps/worker/tests/integration/helpers.ts`

- [ ] **Step 1: Import required modules at top of helpers.ts**

Add these imports (keep existing ones):

```typescript
import { processResumeJob } from '../../src/worker.js';
import { Job } from 'bullmq';
```

- [ ] **Step 2: Append helper function**

At the end of `helpers.ts`, add:

```typescript
/**
 * 自动通过所有 pending review，直到 generation 到达终态
 */
export async function autoApproveLoop(
  prisma: PrismaClient,
  generationId: string,
  maxIterations = 20
): Promise<void> {
  for (let i = 0; i < maxIterations; i++) {
    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id: generationId },
    });

    if (!generation) {
      throw new Error(`Generation not found: ${generationId}`);
    }

    // 终态
    if (
      generation.status === GenerationStatus.APPROVED ||
      generation.status === GenerationStatus.REJECTED ||
      generation.status === GenerationStatus.FAILED
    ) {
      return;
    }

    if (
      generation.status === GenerationStatus.PENDING_REVIEW &&
      generation.currentReviewId
    ) {
      const review = await prisma.generationReview.findUnique({
        where: { id: generation.currentReviewId },
      });

      if (review && !review.action) {
        await prisma.generationReview.update({
          where: { id: review.id },
          data: {
            action: ReviewAction.APPROVE,
            reviewedBy: 'test-e2e',
            reviewedAt: new Date(),
          },
        });

        await processResumeJob(
          createMockJob({
            generationId,
            reviewId: review.id,
            action: 'APPROVE',
          }) as Job<{ generationId: string; reviewId: string; action: string }>
        );

        continue;
      }
    }

    // 如果没有 pending review，等待一下再轮询（某些阶段可能在运行中）
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  throw new Error(`autoApproveLoop exceeded max iterations for generation ${generationId}`);
}
```

- [ ] **Step 3: Commit**

```bash
git add apps/worker/tests/integration/helpers.ts
git commit -m "test(worker): add autoApproveLoop helper for e2e tests"
```

---

## Task 9: Create Worker Full-Workflow E2E Test

**Files:**
- Create: `apps/worker/tests/integration/full-workflow.e2e.test.ts`

- [ ] **Step 1: Write full workflow test**

```typescript
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  vi,
} from 'vitest';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import {
  getTestPrisma,
  cleanDatabase,
  setupIntegrationTests,
  teardownIntegrationTests,
  mockInvoke,
} from './setup.js';
import {
  setPrismaClient,
  initializeNodePrismaClients,
  processJob,
} from '../../src/worker.js';
import {
  createTestGeneration,
  createMockJob,
  autoApproveLoop,
} from './helpers.js';

const testPrisma = getTestPrisma();

vi.mock('@agent/shared/tools', () => ({
  webSearch: vi.fn().mockResolvedValue([
    { title: 'React Docs', url: 'https://react.dev', snippet: 'Official docs', isOfficial: true },
  ]),
}));

vi.mock('@agent/shared/config', () => ({
  getSearchResultsForPlanner: vi.fn().mockResolvedValue([
    { title: 'React Docs', url: 'https://react.dev', snippet: 'Official', isOfficial: true, sourceType: 'OFFICIAL', domainScore: 90 },
  ]),
  scoreSearchResults: vi.fn((results: any[]) => results.map((r) => ({ ...r, domainScore: 80, sourceType: 'OFFICIAL', isOfficial: true }))),
  selectDiverseResults: vi.fn((results: any[]) => results.slice(0, 10)),
  RESEARCH_CONFIG: {
    maxResultsForPlanner: 10,
    maxResultsToStore: 20,
    quota: { official: 5, educational: 3, community: 2, other: 2 },
  },
}));

vi.mock('@agent/shared', async () => {
  const actual = await vi.importActual('@agent/shared');
  return {
    ...actual,
    createAnthropicClient: vi.fn().mockImplementation(() => ({
      invoke: mockInvoke,
    })),
  };
});

describe('Full Workflow E2E', () => {
  beforeAll(async () => {
    await setupIntegrationTests();
    setPrismaClient(testPrisma);
    initializeNodePrismaClients(testPrisma);
    const { setModelFactory } = await import('@agent/shared');
    setModelFactory(() => ({ invoke: mockInvoke }) as any);
  }, 30000);

  afterAll(async () => {
    await teardownIntegrationTests();
  }, 10000);

  beforeEach(async () => {
    await cleanDatabase();
    vi.clearAllMocks();

    const { getSearchResultsForPlanner } = await import('@agent/shared/config');
    vi.mocked(getSearchResultsForPlanner as any).mockResolvedValue([
      { title: 'React Docs', url: 'https://react.dev', snippet: 'Official', isOfficial: true, sourceType: 'OFFICIAL', domainScore: 90 },
    ]);

    mockInvoke.mockImplementation(async (prompt: string) => {
      if (prompt.includes('clarification') || prompt.includes('question')) {
        return {
          content: JSON.stringify([
            { id: 'q1', text: 'What is your experience?', type: 'text' },
          ]),
        };
      }
      if (prompt.includes('scheme') || prompt.includes('tutorial')) {
        return {
          content: JSON.stringify([
            {
              id: 'scheme-1',
              title: 'React Basics',
              description: 'Learn React fundamentals',
              targetAudience: 'beginner',
              learningObjectives: ['Understand JSX', 'Use hooks'],
              estimatedDuration: '4 hours',
              prerequisites: [],
              searchKeywords: ['React'],
            },
          ]),
        };
      }
      if (prompt.includes('outline') || prompt.includes('plan')) {
        return {
          content: JSON.stringify({
            chapters: [
              {
                order: 1,
                title: 'Introduction to React',
                description: 'Basics',
                keyPoints: ['JSX', 'Components'],
                estimatedReadTime: 10,
              },
              {
                order: 2,
                title: 'React Hooks',
                description: 'Hooks deep dive',
                keyPoints: ['useState', 'useEffect'],
                estimatedReadTime: 12,
              },
            ],
          }),
        };
      }
      if (prompt.includes('section') && prompt.includes('outline')) {
        return {
          content: JSON.stringify({
            sections: [
              { order: 1, title: 'Intro', keyPoints: ['Point 1'], targetLength: 500 },
              { order: 2, title: 'Details', keyPoints: ['Point 2'], targetLength: 500 },
            ],
          }),
        };
      }
      if (prompt.includes('content') || prompt.includes('expand')) {
        return {
          content: 'Generated section content for testing.',
          codeBlocks: [],
        };
      }
      if (prompt.includes('validate') || prompt.includes('review')) {
        return {
          content: JSON.stringify({
            passed: true,
            issues: [],
            suggestions: [],
          }),
        };
      }
      return { content: JSON.stringify({}) };
    });
  }, 30000);

  it('should generate a full course with chapters and exercises through all review stages', async () => {
    const generation = await createTestGeneration(testPrisma, {
      topic: 'React Basics',
      targetAudience: 'beginner',
      skillDescription: 'Learn React fundamentals',
      status: GenerationStatus.RESEARCHING,
    });

    const job = createMockJob({
      generationId: generation.id,
      topic: generation.topic,
      targetAudience: generation.targetAudience,
      skillDescription: generation.skillDescription,
    });

    await processJob(job);
    await autoApproveLoop(testPrisma, generation.id, 30);

    const finalGeneration = await testPrisma.tutorialGeneration.findUnique({
      where: { id: generation.id },
      include: { course: { include: { chapters: { include: { sections: true, exercises: true } } } }, reviews: true },
    });

    expect(finalGeneration?.status).toBe(GenerationStatus.APPROVED);
    expect(finalGeneration?.course).not.toBeNull();
    expect(finalGeneration?.course?.chapters.length).toBeGreaterThanOrEqual(2);

    for (const chapter of finalGeneration?.course?.chapters || []) {
      expect(chapter.content).toBeTruthy();
      expect(chapter.aiGenerationStatus).toBe('READY');
      expect(chapter.sections.length).toBeGreaterThan(0);
      expect(chapter.exercises.length).toBeGreaterThan(0);
    }

    const approvedReviews = finalGeneration?.reviews.filter((r) => r.action === 'APPROVE');
    expect(approvedReviews?.length).toBeGreaterThanOrEqual(5);
  }, 120000);
});
```

- [ ] **Step 2: Run the full workflow test**

Run:
```bash
cd /Users/wuww1/project/agent-content-platform/apps/worker && npx vitest run --config vitest.integration.config.ts tests/integration/full-workflow.e2e.test.ts
```

Expected: Test runs through all stages and passes. If it fails due to missing exercise mocks or validation issues, diagnose and fix in the next step.

- [ ] **Step 3: Fix any failing mocks or assertions**

Common issues:
- `plannerReviewer` expects outline in a specific shape: ensure mock JSON exactly matches expected schema.
- `validatorNode` may expect `validationResult` object: adjust mock response.
- If exercises aren't generated, check whether `writerNode` or a dedicated exercise node exists in the graph and mock accordingly.

- [ ] **Step 4: Commit**

```bash
git add apps/worker/tests/integration/full-workflow.e2e.test.ts
git commit -m "test(worker): add full-workflow e2e test"
```

---

## Task 10: Run All Integration Tests

- [ ] **Step 1: Run web integration tests**

```bash
cd /Users/wuww1/project/agent-content-platform/apps/web && npx vitest run --config vitest.integration.config.ts
```

Expected: 4 test suites pass.

- [ ] **Step 2: Run worker integration tests**

```bash
cd /Users/wuww1/project/agent-content-platform/apps/worker && npm run test:integration
```

Expected: All existing tests + `full-workflow.e2e.test.ts` pass.

- [ ] **Step 3: Final commit**

If all tests pass, commit any remaining changes.

---

## Spec Coverage Checklist

| Spec Requirement | Task |
|------------------|------|
| Web API `POST /api/generate` tested | Task 4 |
| Web API `GET /api/status/[id]` tested | Task 5 |
| Web API `POST /api/review/[id]/submit-review` tested | Task 6 |
| Web API `POST /api/retry/[id]` tested | Task 7 |
| Worker auto-approve loop helper | Task 8 |
| Worker full workflow E2E (creation → approved) | Task 9 |
| Final DB assertions (course, chapters, sections, exercises, reviews) | Task 9 |
| No external Redis / browser dependencies | All tasks |
