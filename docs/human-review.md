# 人工审核系统

本文档介绍 AI 教程生成平台中的人工审核机制实现。

## 概述

人工审核是教程生成工作流中的**中断-恢复机制**，在关键阶段（研究、大纲、章节、练习）引入人工检查点，确保生成质量符合要求。

```
AI 生成内容 → 创建审核记录 → 暂停等待 → 人工审核 → 继续/重做/终止
```

## 核心架构

### 1. 数据模型

```prisma
model GenerationReview {
  id             String       // 审核记录 ID
  generationId   String       // 关联的生成任务
  stage          ReviewStage  // 审核阶段
  reviewData     Json?        // 阶段数据快照
  action         ReviewAction? // 审核动作
  comment        String?      // 审核意见
  reviewedBy     String?      // 审核人
  reviewedAt     DateTime?
  parentReviewId String?      // 重新生成关联（追溯链条）
}

enum ReviewStage {
  RESEARCH_REVIEW      // 搜索结果审核
  OUTLINE_REVIEW       // 大纲审核
  CHAPTER_REVIEW       // 章节内容审核
  EXERCISE_REVIEW      // 练习题审核
}

enum ReviewAction {
  APPROVE      // 通过，进入下一步
  REJECT       // 拒绝，终止流程
  REGENERATE   // 重新生成（带修改意见）
}
```

### 2. 状态扩展

```typescript
interface TutorialGenState {
  // ... 其他字段

  // 人工审核相关
  currentReviewStage?: ReviewStage;  // 当前处于哪个审核阶段
  pendingReviewId?: string;          // 当前待审核记录 ID
  reviewFeedback?: string;           // 上次审核的修改意见

  // 各阶段通过标记（用于幂等性检查）
  researchApproved?: boolean;
  outlineApproved?: boolean;
  chaptersApproved?: boolean;
  exercisesApproved?: boolean;
}
```

## 工作流程

### 阶段 1：AI 完成内容生成

各节点在完成阶段任务后，创建审核记录并暂停：

```typescript
// 示例：Research 节点
const review = await prisma.generationReview.create({
  data: {
    generationId: state.generationId,
    stage: ReviewStage.RESEARCH_REVIEW,
    reviewData: {
      searchResults: [...],
      officialCount: 5,
    },
  },
});

await prisma.tutorialGeneration.update({
  data: {
    status: GenerationStatus.PENDING_REVIEW,
    currentReviewStage: ReviewStage.RESEARCH_REVIEW,
    currentReviewId: review.id,
  },
});

return {
  status: GenerationStatus.PENDING_REVIEW,
  currentReviewStage: ReviewStage.RESEARCH_REVIEW,
  pendingReviewId: review.id,
};
```

### 阶段 2：人工审核

管理员通过后台界面查看并操作：

- **通过 (APPROVE)**：内容符合要求，进入下一阶段
- **拒绝 (REJECT)**：内容不合格，终止整个流程
- **重新生成 (REGENERATE)**：提供修改意见，回退到对应阶段重新生成

### 阶段 3：工作流恢复

```
POST /api/admin/reviews/:id/action
        ↓
更新 GenerationReview 记录
        ↓
向 BullMQ 添加 resume-generation 任务
        ↓
Worker 从 checkpoint 恢复状态
        ↓
humanReviewNode 读到审核结果
        ↓
根据 action 分发处理
```

## 审核节点实现

`packages/shared/src/agents/nodes/human-review.ts`

```typescript
export async function humanReviewNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  // 1. 检查待审核记录
  const review = await prisma.generationReview.findUnique({
    where: { id: state.pendingReviewId },
  });

  // 2. 还未审核，保持等待
  if (!review.action) {
    return { status: GenerationStatus.PENDING_REVIEW };
  }

  // 3. 已审核，根据结果处理
  switch (review.action) {
    case ReviewAction.APPROVE:
      return handleApprove(state, review.stage);
    case ReviewAction.REJECT:
      return handleReject(state);
    case ReviewAction.REGENERATE:
      return handleRegenerate(state, review);
  }
}
```

### 处理逻辑

| 动作 | 处理函数 | 行为 |
|------|----------|------|
| APPROVE | `handleApprove` | 根据阶段进入下一状态（PLANNING/WRITING/GENERATING_EXERCISES/APPROVED） |
| REJECT | `handleReject` | 更新状态为 REJECTED，终止流程 |
| REGENERATE | `handleRegenerate` | 回退到对应阶段，保留 feedback 供 AI 参考 |

## API 接口

### 获取审核列表

```
GET /api/admin/reviews?status=pending&stage=RESEARCH_REVIEW

Response:
{
  reviews: [{
    id: string;
    stage: ReviewStage;
    reviewData: Json;
    createdAt: string;
    generation: { topic, targetAudience, status }
  }]
}
```

### 提交审核动作

```
POST /api/admin/reviews/:id/action
Body: { action: "APPROVE" | "REJECT" | "REGENERATE", comment?: string }

Response:
{
  success: true,
  message: "Review approved successfully",
  reviewId: string,
  action: string,
  stage: ReviewStage
}
```

## Worker 恢复机制

```typescript
async function processResumeJob(job) {
  const { generationId, reviewId, action } = job.data;

  // 1. 从数据库恢复 LangGraph 状态
  const checkpoint = await prisma.langGraphCheckpoint.findUnique({
    where: { threadId: generationId },
  });
  const savedState = JSON.parse(checkpoint.state);

  // 2. 注入审核结果，继续执行
  const graph = createTutorialGraph(prisma);
  const result = await graph.invoke(
    { ...savedState, pendingReviewId: reviewId },
    { configurable: { thread_id: generationId } }
  );

  // 3. 更新最终状态
  await prisma.tutorialGeneration.update({
    where: { id: generationId },
    data: { status: result.status },
  });
}
```

## 核心数据关系

### Generation / Review / Job 关系模型

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           TutorialGeneration                             │
│  ┌─────────────────────────────────────────────────────────────────┐   │
│  │  id: "gen_xxx"                                                  │   │
│  │  topic: "React Hooks"                                           │   │
│  │  status: RESEARCHING → PENDING_REVIEW → PLANNING → ...          │   │
│  │  currentReviewId: "rev_002"  ← 当前待审核的 review              │   │
│  │  currentReviewStage: CHAPTER_REVIEW                             │   │
│  │  threadId: "gen_xxx"  ← 用于 LangGraph checkpoint               │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                              ▲                                          │
│         1:N                  │                  1:N                     │
│     ┌────────────────────────┴────────────────────────┐                │
│     │                                                 │                │
│     ▼                                                 ▼                │
│ ┌──────────────────────┐                    ┌──────────────────────┐   │
│ │   GenerationReview   │                    │        Job           │   │
│ │   (审核记录 - 持久)   │                    │   (队列任务 - 临时)   │   │
│ ├──────────────────────┤                    ├──────────────────────┤   │
│ │ id: "rev_001"        │                    │ id: "job_001"        │   │
│ │ generationId: gen_xxx│                    │ name: "generate-tutorial" │
│ │ stage: RESEARCH_REVIEW                    │ data: {generationId, topic}│
│ │ action: APPROVE      │                    │                      │   │
│ │ reviewedAt: Date     │                    │                      │   │
│ ├──────────────────────┤                    ├──────────────────────┤   │
│ │ id: "rev_002"        │                    │ id: "gen_xxx-resume-xxx" │
│ │ generationId: gen_xxx│◄───────────────────│ name: "resume-generation" │
│ │ stage: CHAPTER_REVIEW│   触发              │ data: {generationId,      │
│ │ action: null (待审核) │                    │        reviewId, action}  │
│ └──────────────────────┘                    └──────────────────────┘   │
│                                                                          │
└─────────────────────────────────────────────────────────────────────────┘
```

### 关系详解

**1. Generation : Review = 1:N**

一个生成任务有**多个审核记录**（每个阶段一个）：

| 字段 | 说明 |
|------|------|
| `TutorialGeneration.reviews` | 一个 generation 的所有审核历史 |
| `GenerationReview.generationId` | 外键关联到 generation |
| `GenerationReview.stage` | 审核阶段 (RESEARCH/OUTLINE/CHAPTER/EXERCISE) |
| `GenerationReview.action` | `null`=待审核，有值=已处理 |

**示例流程中的记录**：
- `rev_001`: Research 阶段 → APPROVE → 完成
- `rev_002`: Outline 阶段 → APPROVE → 完成  
- `rev_003`: Chapter 0 阶段 → `null` → **当前待审核**

**2. Generation : Job = 1:N（临时关联）**

一个生成任务会产生**多个队列任务**（BullMQ）：

| Job 类型 | 触发时机 | 作用 |
|---------|---------|------|
| `generate-tutorial` | 用户提交生成请求 | 首次启动工作流 |
| `resume-generation` | 管理员审核后 | 从断点恢复执行 |

```typescript
// Worker 区分处理
if (jobName === 'resume-generation') {
  // 从 checkpoint 恢复状态
  const savedState = await restoreFromCheckpoint(generationId);
  state.pendingReviewId = reviewId;
} else {
  // 首次执行
  const initialState = createInitialState(generationId, topic, targetAudience);
}
```

**3. Review : Job = 间接关联**

Review 通过 `generationId` 间接关联到 Job：

```
Review (rev_003)
    ↓ generationId
Generation (gen_xxx)
    ↓ 触发
Job (resume-generation: {generationId, reviewId: rev_003, action: APPROVE})
```

### 状态流转示例

```
[0] 用户创建生成任务
    └─► DB: TutorialGeneration 创建 (status=RESEARCHING)
    └─► Queue: Job-1 (generate-tutorial)

[1] Worker 执行 Job-1
    └─► 完成 Research → 创建 Review-1 (stage=RESEARCH_REVIEW)
    └─► DB: Generation.status = PENDING_REVIEW
    └─► LangGraph 保存 Checkpoint，任务结束

[2] 管理员审核 Review-1 → APPROVE
    └─► DB: Review-1.action = APPROVE
    └─► Queue: Job-2 (resume-generation, reviewId=rev_001)

[3] Worker 执行 Job-2
    └─► 从 Checkpoint 恢复
    └─► 执行 Planner → 创建 Review-2 (stage=OUTLINE_REVIEW)
    └─► DB: Generation.status = PENDING_REVIEW
    └─► Checkpoint 更新，任务结束

[4] 管理员审核 Review-2 → REGENERATE
    └─► DB: Review-2.action = REGENERATE
    └─► Queue: Job-3 (resume-generation, reviewId=rev_002)

[5] Worker 执行 Job-3
    └─► humanReviewNode 检测到 REGENERATE
    └─► 返回 status=PLANNING，回退到 plannerNode
    └─► Planner 重新生成 → 创建 Review-3
```

### 关键字段映射

| 字段 | 所属表 | 作用 |
|------|--------|------|
| `Generation.id` | TutorialGeneration | 全局唯一标识，关联核心 |
| `Generation.currentReviewId` | TutorialGeneration | 指向当前待审核的 review |
| `Generation.threadId` | TutorialGeneration | LangGraph checkpoint 标识 |
| `Review.generationId` | GenerationReview | 外键关联到 Generation |
| `Review.parentReviewId` | GenerationReview | 重新生成时的父子关系 |
| `Job.data.generationId` | BullMQ Job | 临时关联到 Generation |
| `Job.data.reviewId` | BullMQ Job | 恢复时携带的审核记录 ID |

## 关键设计

### 1. 幂等性保障

每个阶段都有通过标记，防止重复处理：

```typescript
if (generation?.researchApproved) {
  return { status: GenerationStatus.PLANNING };
}
```

### 2. 状态持久化

- 使用 `LangGraphCheckpoint` 表保存完整状态
- Worker 重启后可自动恢复未完成的任务

### 3. 重新生成链条

通过 `parentReviewId` 建立审核记录间的关联，便于追溯修改历史。

### 4. 反馈传递

重新生成时，`reviewFeedback` 会传递给 AI 节点，指导其调整生成策略：

```typescript
if (state.reviewFeedback) {
  // 根据反馈调整搜索策略/大纲结构/写作风格
}
```

## 后台管理界面

路径：`/admin/reviews`

功能：
- 查看待审核列表（按阶段筛选）
- 查看审核详情（搜索结果/大纲/章节内容）
- 执行审核操作（通过/拒绝/重新生成）

## 相关文件

- `packages/shared/src/agents/nodes/human-review.ts` - 审核节点实现
- `packages/shared/src/agents/state.ts` - 状态定义
- `packages/shared/prisma/schema.prisma` - 数据模型
- `apps/web/app/api/admin/reviews/route.ts` - 审核列表 API
- `apps/web/app/api/admin/reviews/[id]/action/route.ts` - 审核动作 API
- `apps/web/app/admin/reviews/page.tsx` - 审核管理页面
- `apps/worker/src/worker.ts` - Worker 恢复逻辑
