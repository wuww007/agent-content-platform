# Fix Generation Status Inconsistency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent concurrent resume jobs from corrupting LangGraph checkpoint state, fix planner idempotency, and ensure database/course status stays consistent with the workflow.

**Architecture:** Add a Redis-based distributed lock around `processJob` and `processResumeJob` using `Redlock` or a simple `SET NX EX` pattern. Fix `plannerNode` to skip creating duplicate `OUTLINE_REVIEW` records when one already exists. Synchronize `currentReviewStage` and `currentReviewId` back to `tutorialGeneration` at the end of both job handlers.

**Tech Stack:** TypeScript, BullMQ, Redis (ioredis), Prisma, LangGraph

---

### File Map

- **Modify:** `apps/worker/src/worker.ts` — Add distributed lock helpers, wrap job handlers, sync additional fields on completion.
- **Modify:** `packages/shared/src/agents/nodes/planner.ts` — Add idempotency guard before creating a new `OUTLINE_REVIEW` record.
- **Create:** `scripts/fix-stuck-generation.ts` — One-off script to reset a stuck course/chapter back to `OUTLINE` so the workflow can restart cleanly.

---

### Task 1: Add Redis Lock Utility in Worker

**Files:**
- Modify: `apps/worker/src/worker.ts`

- [ ] **Step 1: Add `ioredis` import and lock helper functions at the top of the file**

Insert after the existing imports (around line 13):

```typescript
import IORedis from "ioredis";

const redis = new IORedis({
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379"),
  maxRetriesPerRequest: null,
});

const LOCK_TTL_MS = 30000;

async function acquireLock(lockKey: string): Promise<string | null> {
  const token = `${Date.now()}-${Math.random()}`;
  const result = await redis.set(lockKey, token, "PX", LOCK_TTL_MS, "NX");
  if (result === "OK") {
    return token;
  }
  return null;
}

async function releaseLock(lockKey: string, token: string): Promise<void> {
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  await redis.eval(script, 1, lockKey, token);
}
```

- [ ] **Step 2: Commit the change**

```bash
git add apps/worker/src/worker.ts
git commit -m "feat(worker): add Redis distributed lock helpers"
```

---

### Task 2: Wrap Job Handlers with Distributed Lock

**Files:**
- Modify: `apps/worker/src/worker.ts`

- [ ] **Step 1: Wrap `processJob` call inside the BullMQ worker with the lock**

Find the `while (attempts < MAX_RETRIES)` block (around line 398) inside the worker callback. Wrap the entire `processJob` execution with `acquireLock`/`releaseLock`:

```typescript
      // 默认处理generate-tutorial任务
      let attempts = 0;
      let lastError: Error | undefined;

      const lockKey = `tutorial-generation:lock:${generationId}`;
      const token = await acquireLock(lockKey);
      if (!token) {
        logger.warn(
          { generationId, jobId: job.id, jobName },
          "Could not acquire lock, skipping job"
        );
        return;
      }

      try {
        while (attempts < MAX_RETRIES) {
          try {
            return await processJob(job as Job<GenerationJobData>);
          } catch (error) {
            attempts++;
            lastError = error as Error;

            if (attempts < MAX_RETRIES) {
              logger.warn(
                {
                  generationId: (job.data as GenerationJobData).generationId,
                  attempt: attempts,
                  jobId: job.id,
                },
                `Job failed, retrying in ${RETRY_DELAY_MS}ms...`
              );
              await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
            }
          }
        }

        throw lastError;
      } finally {
        await releaseLock(lockKey, token);
      }
```

- [ ] **Step 2: Wrap `processResumeJob` call with the same lock pattern**

Find the `if (jobName === "resume-generation")` branch (around line 384). Replace the direct call with:

```typescript
      if (jobName === "resume-generation") {
        const lockKey = `tutorial-generation:lock:${generationId}`;
        const token = await acquireLock(lockKey);
        if (!token) {
          logger.warn(
            { generationId, jobId: job.id, jobName },
            "Could not acquire lock for resume, skipping job"
          );
          return;
        }
        try {
          return await processResumeJob(
            job as Job<{
              generationId: string;
              reviewId: string;
              action: string;
            }>
          );
        } finally {
          await releaseLock(lockKey, token);
        }
      }
```

- [ ] **Step 3: Commit the change**

```bash
git add apps/worker/src/worker.ts
git commit -m "feat(worker): wrap job handlers with distributed lock"
```

---

### Task 3: Sync `currentReviewStage` and `currentReviewId` on Job Completion

**Files:**
- Modify: `apps/worker/src/worker.ts`

- [ ] **Step 1: Update `processJob` final update to include review fields**

Find the final `prisma.tutorialGeneration.update` inside `processJob` (around line 132). Replace it with:

```typescript
    // 根据结果更新 TutorialGeneration 状态
    const finalStatus = result.status || GenerationStatus.PENDING_REVIEW;

    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: finalStatus,
        currentChapterIndex: result.currentChapterIndex || 0,
        revisionAttempts: result.revisionAttempts || {},
        currentReviewStage: result.currentReviewStage || null,
        currentReviewId: result.pendingReviewId || null,
      },
    });
```

- [ ] **Step 2: Update `processResumeJob` final update to include review fields**

Find the final `prisma.tutorialGeneration.update` inside `processResumeJob` (around line 313). Replace it with:

```typescript
    // 更新最终状态
    // 注意：如果执行被 interrupt() 中断，result 可能只包含 __interrupt__ 而没有 status
    const finalStatus = result?.status || GenerationStatus.PENDING_REVIEW;

    await prisma.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: finalStatus,
        currentChapterIndex: result?.currentChapterIndex || 0,
        revisionAttempts: result?.revisionAttempts || {},
        currentReviewStage: result?.currentReviewStage || null,
        currentReviewId: result?.pendingReviewId || null,
      },
    });
```

- [ ] **Step 3: Commit the change**

```bash
git add apps/worker/src/worker.ts
git commit -m "fix(worker): sync currentReviewStage and currentReviewId on completion"
```

---

### Task 4: Make `plannerNode` Idempotent for OUTLINE_REVIEW

**Files:**
- Modify: `packages/shared/src/agents/nodes/planner.ts`

- [ ] **Step 1: Insert an idempotency check before creating the outline review**

Inside `plannerNode`, find the comment `// 检查是否已有章节且需要审核` (around line 59). **Before** the `if (existingGeneration?.course?.chapters && ...)` block, add:

```typescript
    // 幂等性：如果已经存在同阶段的待审核记录，直接返回等待
    const existingPendingReview = await getPrismaContext().generationReview.findFirst({
      where: {
        generationId: state.generationId,
        stage: ReviewStage.OUTLINE_REVIEW,
        action: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (existingPendingReview) {
      logger.info(
        {
          generationId: state.generationId,
          reviewId: existingPendingReview.id,
        },
        "Pending OUTLINE_REVIEW already exists, skipping duplicate creation"
      );
      return {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.OUTLINE_REVIEW,
        pendingReviewId: existingPendingReview.id,
        reviewFeedback: undefined,
      };
    }
```

Make sure this block is placed **after** the `outlineApproved` skip check and **before** the "Course and chapters already exist" check.

- [ ] **Step 2: Run typecheck for the shared package**

Run:
```bash
cd packages/shared && npm run typecheck
```
Expected: PASS (no type errors).

- [ ] **Step 3: Commit the change**

```bash
git add packages/shared/src/agents/nodes/planner.ts
git commit -m "fix(planner): skip creating duplicate OUTLINE_REVIEW when one is pending"
```

---

### Task 5: Create Data-Fix Script for Stuck Generation

**Files:**
- Create: `scripts/fix-stuck-generation.ts`

- [ ] **Step 1: Write the script**

```typescript
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgresql://user:password@localhost:5432/ai_tutorial",
});
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const generationId = process.argv[2];
  if (!generationId) {
    console.error("Usage: npx tsx scripts/fix-stuck-generation.ts <generationId>");
    process.exit(1);
  }

  const generation = await prisma.tutorialGeneration.findUnique({
    where: { id: generationId },
    include: { course: { include: { chapters: true } } },
  });

  if (!generation) {
    console.error("Generation not found");
    process.exit(1);
  }

  if (!generation.course) {
    console.log("No course associated, nothing to fix.");
    await prisma.$disconnect();
    return;
  }

  await prisma.$transaction(async (tx) => {
    // 1. 删除未处理的重复 OUTLINE_REVIEW，只保留最新的一条
    const pendingOutlineReviews = await tx.generationReview.findMany({
      where: {
        generationId,
        stage: "OUTLINE_REVIEW",
        action: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (pendingOutlineReviews.length > 1) {
      const idsToDelete = pendingOutlineReviews.slice(1).map((r) => r.id);
      await tx.generationReview.deleteMany({
        where: { id: { in: idsToDelete } },
      });
      console.log(`Deleted ${idsToDelete.length} duplicate pending OUTLINE_REVIEW records.`);
    }

    // 2. 重置课程和所有章节为 OUTLINE 状态
    await tx.chapter.updateMany({
      where: { courseId: generation.course!.id },
      data: {
        aiGenerationStatus: "OUTLINE",
        content: "",
        originalContent: null,
        codeBlocks: null,
        validationIssues: null,
      },
    });

    await tx.course.update({
      where: { id: generation.course!.id },
      data: {
        aiGenerationStatus: "OUTLINE",
      },
    });

    // 3. 重置 generation 状态为 PENDING_REVIEW，并指向保留的 review
    const remainingReview = pendingOutlineReviews[0];
    await tx.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: "PENDING_REVIEW",
        currentReviewStage: "OUTLINE_REVIEW",
        currentReviewId: remainingReview?.id || null,
        currentChapterIndex: 0,
      },
    });

    // 4. 删除 checkpoint，让 LangGraph 下次从当前状态重新计算
    await tx.langGraphCheckpoint.deleteMany({
      where: { threadId: generationId },
    });
  });

  console.log(`Fixed generation ${generationId}. Course and chapters reset to OUTLINE.`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
```

- [ ] **Step 2: Run the script against the stuck generation**

Run:
```bash
npx tsx scripts/fix-stuck-generation.ts cmnxjf76h00003kibbt46xkfh
```
Expected output:
```
Deleted 1 duplicate pending OUTLINE_REVIEW records.
Fixed generation cmnxjf76h00003kibbt46xkfh. Course and chapters reset to OUTLINE.
```

- [ ] **Step 3: Verify in database**

Run:
```bash
DATABASE_URL="postgresql://user:password@localhost:5432/ai_tutorial" NODE_ENV=development npx tsx -e "
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
async function main() {
  const gen = await prisma.tutorialGeneration.findUnique({
    where: { id: 'cmnxjf76h00003kibbt46xkfh' },
    include: { course: { include: { chapters: { take: 1 } } }, reviews: { where: { stage: 'OUTLINE_REVIEW', action: null } } }
  });
  console.log(JSON.stringify({
    status: gen?.status,
    currentReviewStage: gen?.currentReviewStage,
    courseStatus: gen?.course?.aiGenerationStatus,
    chapterStatus: gen?.course?.chapters[0]?.aiGenerationStatus,
    pendingOutlineReviews: gen?.reviews.length,
  }, null, 2));
  await prisma.\$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
"
```
Expected:
```json
{
  "status": "PENDING_REVIEW",
  "currentReviewStage": "OUTLINE_REVIEW",
  "courseStatus": "OUTLINE",
  "chapterStatus": "OUTLINE",
  "pendingOutlineReviews": 1
}
```

- [ ] **Step 4: Commit the script**

```bash
git add scripts/fix-stuck-generation.ts
git commit -m "chore: add script to fix stuck generation state"
```

---

### Task 6: Worker Typecheck & Final Verification

**Files:**
- Modify: `apps/worker/src/worker.ts` (ensure no type errors)

- [ ] **Step 1: Run worker typecheck**

```bash
cd apps/worker && npm run typecheck
```
Expected: PASS.

- [ ] **Step 2: (Optional) Start dev worker and confirm it boots**

If the local dev environment is available:
```bash
cd apps/worker && npm run build && npm run start
```
Expected log line: `Worker is ready` within a few seconds.
Stop it with Ctrl-C after confirming.

- [ ] **Step 3: Final commit if any last changes**

If no further changes, mark complete.

---

## Spec Coverage Checklist

| Requirement | Task |
|---|---|
| Prevent concurrent resume from corrupting state | Task 2 (distributed lock) |
| Prevent duplicate OUTLINE_REVIEW records | Task 4 (planner idempotency) |
| Keep DB `currentReviewStage` in sync with checkpoint | Task 3 (sync fields) |
| Fix the currently stuck generation | Task 5 (data-fix script) |

## Notes for Agentic Workers

- The `apps/worker/src/worker.ts` file currently uses `new Queue(...)` and `new Worker(...)`. `ioredis` is already a transitive dependency via BullMQ, but it may not be in `apps/worker/package.json`. If `npm run typecheck` fails with "Cannot find module 'ioredis'", add `"ioredis": "^5.4.0"` to `apps/worker/package.json` dependencies (it is already used implicitly).
- Do **not** modify the checkpointer (`packages/shared/src/agents/checkpointer.ts`) unless type errors demand it. The plan keeps changes localized.
- When editing `apps/worker/src/worker.ts`, be careful not to break the `processingJobs` Set logic — leave it in place as a second line of defense.
