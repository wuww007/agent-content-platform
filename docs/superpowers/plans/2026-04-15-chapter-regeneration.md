# 章节审核重新生成功能实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在章节内容审核阶段支持"重新生成内容"（保留 sections 大纲），并隐藏"拒绝"和"重新生成课程"按钮。

**Architecture:** 复用现有 `REGENERATE` action，修改 `human-review.ts` 中 `CHAPTER_REVIEW` 的处理逻辑：保留 sections 记录但清空其 content，重置状态后回到 `WRITING`。前端条件渲染 `CHAPTER_REVIEW` 阶段的按钮。

**Tech Stack:** Next.js (App Router), React, TypeScript, Prisma, LangGraph, Vitest, MSW

---

## 文件变更清单

- **Modify:** `apps/web/app/admin/reviews/[id]/page.tsx` — 前端按钮条件渲染
- **Modify:** `packages/shared/src/agents/nodes/human-review.ts` — 后端 `CHAPTER_REVIEW` REGENERATE 逻辑
- **Modify:** `packages/shared/tests/unit/nodes/human-review.test.ts` — 后端单元测试
- **Modify:** `apps/web/test/mocks/handlers.ts` — 新增 admin review API mock
- **Modify:** `apps/web/test/mocks/factories.ts` — 新增 review 工厂函数
- **Create:** `apps/web/test/pages/admin/reviews/[id]/page.test.tsx` — 前端页面测试

---

### Task 1: 前端页面按钮调整

**Files:**
- Modify: `apps/web/app/admin/reviews/[id]/page.tsx`

目标：在 `CHAPTER_REVIEW` 阶段，审核操作区域只显示「通过」和「重新生成内容」，隐藏「拒绝」和原来的「重新生成」按钮。

- [x] **Step 1: 修改 Action 按钮渲染逻辑**

在 `!isProcessed` 的分支中，将按钮区域改为条件渲染。非 `CHAPTER_REVIEW` 阶段保持原样，`CHAPTER_REVIEW` 阶段只显示两个按钮。

修改这一段：

```tsx
<div className="flex gap-4">
  {review.stage === "CHAPTER_REVIEW" ? (
    <>
      <Button
        variant="success"
        className="flex-1 py-3"
        onClick={() => handleAction("APPROVE")}
        disabled={actionLoading}
      >
        {actionLoading ? "处理中..." : "通过"}
      </Button>
      <Button
        variant="primary"
        className="flex-1 py-3"
        onClick={() => handleAction("REGENERATE")}
        disabled={actionLoading}
      >
        {actionLoading ? "处理中..." : "重新生成内容"}
      </Button>
    </>
  ) : (
    <>
      <Button
        variant="success"
        className="flex-1 py-3"
        onClick={() => handleAction("APPROVE")}
        disabled={actionLoading}
      >
        {actionLoading ? "处理中..." : "通过"}
      </Button>
      <Button
        variant="primary"
        className="flex-1 py-3"
        onClick={() => handleAction("REGENERATE")}
        disabled={actionLoading}
      >
        {actionLoading ? "处理中..." : "重新生成"}
      </Button>
      <Button
        variant="danger"
        className="flex-1 py-3"
        onClick={() => handleAction("REJECT")}
        disabled={actionLoading}
      >
        {actionLoading ? "处理中..." : "拒绝"}
      </Button>
    </>
  )}
</div>
```

- [x] **Step 2: 验证修改后的页面能正常编译**

Run:
```bash
cd apps/web && npx next build --no-lint 2>&1 | head -n 30
```

Expected: 编译通过，无类型错误。

---

### Task 2: 前端测试基础设施扩展

**Files:**
- Modify: `apps/web/test/mocks/factories.ts`
- Modify: `apps/web/test/mocks/handlers.ts`
- Create: `apps/web/test/pages/admin/reviews/[id]/page.test.tsx`

- [x] **Step 1: 在 factories.ts 增加 review 工厂函数**

```typescript
export function createReview(overrides: Partial<any> = {}): any {
  return {
    id: 'rev-1',
    stage: 'CHAPTER_REVIEW',
    reviewData: {
      chapterIndex: 0,
      chapterId: 'ch-1',
      chapterTitle: '第一章：入门',
      chapterContent: '# 简介\n\n这是第一章内容。',
    },
    action: null,
    comment: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '2024-01-15T08:00:00.000Z',
    generation: {
      id: 'gen-1',
      topic: 'React 前端开发',
      targetAudience: '前端初学者',
      status: 'PENDING_REVIEW',
      chapters: [
        { id: 'ch-1', order: 1, title: '第一章：入门', content: '# 简介', description: '介绍', estimatedTime: 10 },
      ],
    },
    ...overrides,
  };
}
```

- [x] **Step 2: 在 handlers.ts 增加 admin review mock**

在文件顶部增加：

```typescript
let reviewResponse: any = null;

export function setReviewResponse(data: any) {
  reviewResponse = data;
}
```

在 handlers 数组中增加：

```typescript
http.get('/api/admin/reviews/:id', () => {
  if (!reviewResponse) {
    return new HttpResponse(null, { status: 404 });
  }
  return HttpResponse.json({ review: reviewResponse });
}),

http.get('/api/admin/reviews', () => {
  return HttpResponse.json({ reviews: [] });
}),

http.post('/api/admin/reviews/:id/action', async () => {
  return HttpResponse.json({ success: true });
}),
```

- [x] **Step 3: 新建 admin review page 测试文件**

创建 `apps/web/test/pages/admin/reviews/[id]/page.test.tsx`：

```tsx
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '../../../../utils/render-page';
import { setReviewResponse } from '../../../../mocks/handlers';
import { mockPush, setMockParams, resetNavigationMocks } from '../../../../mocks/navigation';
import { createReview } from '../../../../mocks/factories';
import ReviewDetailPage from '../../../../../app/admin/reviews/[id]/page';

describe('Admin ReviewDetail Page', () => {
  beforeEach(() => {
    resetNavigationMocks();
    setMockParams({ id: 'rev-1' });
  });

  it('shows only approve and regenerate-content buttons in CHAPTER_REVIEW', async () => {
    setReviewResponse(createReview({ stage: 'CHAPTER_REVIEW' }));
    render(<ReviewDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '重新生成内容' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '拒绝' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '重新生成' })).not.toBeInTheDocument();
    });
  });

  it('shows all three buttons in OUTLINE_REVIEW', async () => {
    setReviewResponse(createReview({ stage: 'OUTLINE_REVIEW', reviewData: { chapters: [] } }));
    render(<ReviewDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '重新生成' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument();
    });
  });
});
```

- [x] **Step 4: 运行前端测试**

Run:
```bash
cd apps/web && npx vitest run test/pages/admin/reviews/\[id\]/page.test.tsx
```

Expected: 测试通过。

---

### Task 3: 后端 human-review REGENERATE 逻辑调整

**Files:**
- Modify: `packages/shared/src/agents/nodes/human-review.ts`

目标：在 `CHAPTER_REVIEW` 阶段，保留 sections 记录，仅清空其 content，然后回到 `WRITING`。

- [x] **Step 1: 修改 handleRegenerate 的 CHAPTER_REVIEW 分支**

找到 `handleRegenerate` 函数中 `case ReviewStage.CHAPTER_REVIEW:` 部分，替换为以下逻辑：

```typescript
case ReviewStage.CHAPTER_REVIEW:
  backToStatus = GenerationStatus.WRITING;

  // 获取当前章节
  const chapter = await getPrismaContext().chapter.findFirst({
    where: {
      generationId: state.generationId,
      order: state.currentChapterIndex,
    },
  });

  if (chapter) {
    // 检查是否存在 sections
    const existingSections = await getPrismaContext().section.findMany({
      where: { chapterId: chapter.id },
    });

    if (existingSections.length > 0) {
      // 保留 sections 大纲，仅清空 content
      await getPrismaContext().section.updateMany({
        where: { chapterId: chapter.id },
        data: {
          content: '',
          codeBlocks: [],
          status: 'OUTLINED' as any,
        },
      });
    } else {
      // 没有 sections 时降级为原有行为：清空 chapter content
      await getPrismaContext().chapter.updateMany({
        where: {
          generationId: state.generationId,
          order: state.currentChapterIndex,
        },
        data: {
          content: '',
          aiGenerationStatus: 'OUTLINE' as any,
        },
      });
    }

    // 统一清空 chapter content 并重置生成状态
    await getPrismaContext().chapter.update({
      where: { id: chapter.id },
      data: {
        content: '',
        aiGenerationStatus: 'GENERATING' as any,
      },
    });
  }
  break;
```

注意：上述代码使用了 `as any` 是因为 Prisma 生成的 client 中 enum 字面量可能有类型限制。请根据实际编译情况，如果类型通过可去掉 `as any`。

- [x] **Step 2: 显式返回 writingPhase 为 expanding**

在 `handleRegenerate` 函数的返回值中，对于 `CHAPTER_REVIEW` 阶段需要携带 `writingPhase` 和 `currentSectionIndex`：

```typescript
const returnData: Partial<TutorialGenState> = {
  status: backToStatus,
  currentReviewStage: review.stage,
  pendingReviewId: undefined,
  reviewFeedback: review.comment || undefined,
};

if (review.stage === ReviewStage.CHAPTER_REVIEW) {
  returnData.writingPhase = 'expanding' as any;
  returnData.currentSectionIndex = 0;
}

return returnData;
```

需要导入 `WritingPhase`：

```typescript
import { TutorialGenState, WritingPhase } from '../state.js';
```

文件顶部已经有 `import { TutorialGenState } from '../state.js';`，追加 `WritingPhase` 即可。

- [x] **Step 3: 编译检查**

Run:
```bash
cd packages/shared && npx tsc --noEmit
```

Expected: 无类型错误。

---

### Task 4: 后端单元测试

**Files:**
- Modify: `packages/shared/tests/unit/nodes/human-review.test.ts`

- [x] **Step 1: 新增 CHAPTER_REVIEW REGENERATE 测试**

在 `human-review.test.ts` 末尾（在 `describe('humanReviewNode', () => { ... })` 内）增加：

```typescript
it('should preserve sections and reset to expanding for CHAPTER_REVIEW REGENERATE', async () => {
  prismaMock.generationReview.findUnique.mockResolvedValue({
    id: 'review-1',
    stage: ReviewStage.CHAPTER_REVIEW,
    action: 'REGENERATE',
    comment: '需要更多示例',
    reviewData: {},
    reviewedBy: 'admin',
    reviewedAt: new Date(),
    createdAt: new Date(),
    generationId: 'gen-1',
    parentReviewId: null,
  } as any);

  prismaMock.chapter.findFirst.mockResolvedValue({
    id: 'ch-1',
    generationId: 'gen-1',
    order: 0,
    courseId: 'course-1',
  } as any);

  prismaMock.section.findMany.mockResolvedValue([
    { id: 'sec-1', chapterId: 'ch-1' },
  ] as any);

  prismaMock.section.updateMany.mockResolvedValue({ count: 1 } as any);
  prismaMock.chapter.update.mockResolvedValue({ id: 'ch-1' } as any);
  prismaMock.tutorialGeneration.update.mockResolvedValue({ id: 'gen-1' } as any);

  const result = await humanReviewNode({
    ...baseState,
    currentChapterIndex: 0,
  } as TutorialGenState);

  expect(result.status).toBe(GenerationStatus.WRITING);
  expect(result.writingPhase).toBe('expanding');
  expect(result.currentSectionIndex).toBe(0);
  expect(prismaMock.section.updateMany).toHaveBeenCalledWith({
    where: { chapterId: 'ch-1' },
    data: {
      content: '',
      codeBlocks: [],
      status: expect.anything(),
    },
  });
  expect(prismaMock.chapter.update).toHaveBeenCalledWith({
    where: { id: 'ch-1' },
    data: {
      content: '',
      aiGenerationStatus: expect.anything(),
    },
  });
});
```

- [x] **Step 2: 运行后端测试**

Run:
```bash
cd packages/shared && npx vitest run tests/unit/nodes/human-review.test.ts
```

Expected: 所有测试通过。

---

### Task 5: 手动端到端验证

**Files:**
- None

- [ ] **Step 1: 启动开发服务器**

Run:
```bash
npm run dev
```

或者如果是 turborepo：
```bash
npx turbo run dev --filter=web --filter=worker
```

- [ ] **Step 2: 创建测试数据并验证**

1. 进入管理员审核列表 `/admin/reviews`
2. 找到一条 `CHAPTER_REVIEW` 阶段的记录
3. 确认页面显示「通过」和「重新生成内容」两个按钮
4. 确认没有「拒绝」和「重新生成」按钮
5. 输入审核意见后点击「重新生成内容」
6. 在数据库中检查：该章节的 sections 仍存在，但 content 被清空，section status 变为 OUTLINED
7. Worker 恢复后，检查日志确认 writer 从 expanding 阶段开始执行

- [ ] **Step 3: 验证其他阶段不受影响**

进入 `OUTLINE_REVIEW` 或 `RESEARCH_REVIEW` 阶段的记录，确认仍然显示「通过」「重新生成」「拒绝」三个按钮。

---

### Task 6: 提交代码

- [x] **Step 1: 提交所有变更**

```bash
git add apps/web/app/admin/reviews/\[id\]/page.tsx

git add apps/web/test/mocks/handlers.ts

git add apps/web/test/mocks/factories.ts

git add apps/web/test/pages/admin/reviews/\[id\]/page.test.tsx

git add packages/shared/src/agents/nodes/human-review.ts

git add packages/shared/tests/unit/nodes/human-review.test.ts

git add docs/superpowers/specs/2026-04-15-chapter-regeneration-design.md

git add docs/superpowers/plans/2026-04-15-chapter-regeneration.md

git commit -m "feat(admin): support regenerating chapter content while preserving outline

- In CHAPTER_REVIEW stage, show only 'Approve' and 'Regenerate Content' buttons
- Hide 'Reject' and 'Regenerate' buttons for chapter-level review
- Preserve section outlines and reset to expanding phase on regenerate
- Add frontend and backend tests"
```
