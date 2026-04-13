# 端到端课程生成测试设计

## 目标

建立覆盖 Web API 层与 Worker 完整业务流的端到端集成测试，验证用户从创建课程到生成所有章节和练习的完整链路。

## 范围

- **Web API 集成测试**（`apps/web/tests/integration/`）：直接测试 Next.js API routes，验证路由层与数据库/队列的交互。
- **Worker 完整流程 E2E 测试**（`apps/worker/tests/integration/full-workflow.e2e.test.ts`）：模拟真实工作流运行，自动通过所有人工审核点，直到课程和练习全部生成完毕。
- **暂时不包含**：浏览器 UI 自动化（Playwright），后续可扩展。

## 架构

```
apps/
├── web/
│   └── tests/
│       └── integration/
│           ├── api-generate.test.ts
│           ├── api-status.test.test.ts
│           ├── api-review.test.ts
│           ├── api-retry.test.ts
│           └── setup.ts
│
└── worker/
    └── tests/
        └── integration/
            ├── full-workflow.e2e.test.ts   <-- 新增
            ├── node-flow.test.ts           <-- 已有
            ├── human-review.test.ts        <-- 已有
            └── setup.ts                    <-- 已有
```

## 1. Web API 集成测试

### 测试方式

使用 `node-mocks-http` 构造 `Request`/`Response` 对象，直接导入并调用 API route handler。不启动 HTTP 服务器，不依赖真实 Redis。

### 公共 Setup（`apps/web/tests/integration/setup.ts`）

- 引入 `packages/shared/tests/integration/setup.ts` 中的 `setupIntegrationTests` / `teardownIntegrationTests` / `cleanDatabase`
- mock BullMQ `Queue` 的 `add` / `getJob` / `getState` 方法
- mock `process.env.DATABASE_URL` 指向 test DB

### 覆盖接口

#### `POST /api/generate`

**验证点：**
- 201 Created，返回 `id` 和 `status: RESEARCHING`
- 数据库中存在对应的 `TutorialGeneration` 记录
- `Queue.add` 被调用一次，参数包含 `generate-tutorial` 和 generationId

#### `GET /api/status/[id]`

**验证点：**
- 200 OK，返回结构包含 `id`, `topic`, `status`, `chapters`, `pendingReview`
- generation 不存在时返回 404

#### `POST /api/review/[id]/submit-review`

**验证点：**
- action = `APPROVE` 时，更新 review 记录并向队列添加 `resume-generation` 任务
- action = `REJECT` 时，更新状态为 REJECTED
- 缺少 reviewId 返回 400
- review 已处理返回 400

#### `POST /api/retry/[id]`

**验证点：**
- 仅允许重试 FAILED 任务
- 清理 checkpoint 和对应数据
- 重新向队列添加 `generate-tutorial` 任务
- 状态更新为指定的 `restartFrom`

## 2. Worker 完整流程 E2E 测试

### 测试文件

`apps/worker/tests/integration/full-workflow.e2e.test.ts`

### 测试逻辑

一个测试用例串联整个生命周期：

1. **初始化**
   - 清理数据库
   - 初始化 Prisma context 和 LLM mock factory

2. **创建 generation**
   - 直接通过 Prisma 写入一条 `TutorialGeneration` 记录（带 `skillDescription`，触发 clarification 流程）

3. **启动工作流**
   - 构造 mock job，调用 `processJob`

4. **自动处理所有 interrupt**
   - 写一个 `autoApproveLoop(generationId)` 辅助函数：
     - 轮询数据库获取 generation 状态
     - 若状态为 `PENDING_REVIEW`，读取 `currentReviewStage` 和 `currentReviewId`
     - 直接更新 review 记录的 `action = APPROVE`
     - 调用 `processResumeJob` 继续工作流
     - 重复直到状态进入终态（`APPROVED`、`REJECTED`、`FAILED`）
   - 循环需处理多章情况：`CHAPTER_REVIEW` 阶段会反复出现，直到所有章节写完

5. **最终断言**
   - `generation.status === APPROVED`
   - `course` 已创建且 `isPublished === true`
   - `chapters.length >= 2`（由 mock outline 固定返回 2 章）
   - 每章 `content` 非空，`aiGenerationStatus === READY`
   - 每章 `sections.length > 0`
   - `exercises` 已生成（每章至少包含练习题）
   - `reviews` 数量等于实际经过的审核阶段数，且每条 review 的 `action === APPROVE`
   - `langGraphCheckpoint` 存在最终状态

### Mock 策略

复用已有 mock 文件并补充：

- `@agent/shared/tools` → `webSearch` 返回固定搜索结果
- `@agent/shared/config` → `getSearchResultsForPlanner`、`scoreSearchResults` 等返回固定值
- `@agent/shared`（model factory）→ `invoke` 返回固定 JSON：
  - clarification 问题
  - clarification 方案
  - outline（2 章）
  - 每章 sections outline
  - section content（含可能的 continuation）
  - validator 通过
  - exercises 数据（quiz + coding + shortAnswer）
- BullMQ `Queue` → mock `add`、`getJob`、`getState`

### 预期审核阶段序列

带 `skillDescription` 的完整流程：
1. `REQUIREMENT_CLARIFICATION`（问题）
2. `REQUIREMENT_CLARIFICATION`（方案选择）
3. `RESEARCH_REVIEW`
4. `OUTLINE_REVIEW`
5. `CHAPTER_REVIEW`（第 1 章）
6. `CHAPTER_REVIEW`（第 2 章）
7. `EXERCISE_REVIEW`

`autoApproveLoop` 需按顺序自动通过这 7 个阶段。

## 3. 共享资源

### 数据库

- 复用 `packages/shared/tests/integration/setup.ts` 的 test DB 逻辑
- `apps/web` 和 `apps/worker` 的集成测试各自通过 `beforeAll` / `afterAll` 调用 `setupIntegrationTests` / `teardownIntegrationTests`
- 每个测试文件通过 `beforeEach` 调用 `cleanDatabase`

### 辅助函数

在 `apps/worker/tests/integration/helpers.ts` 中已有：
- `createTestGeneration`
- `createTestReview`
- `createTestCheckpoint`
- `createMockJob`
- `expectCheckpointState`

新增：
- `autoApproveLoop(prisma, generationId)`：轮询并自动通过所有 pending review

## 4. 执行策略

- `apps/web` 新增 `vitest.integration.config.ts`，`include: ['tests/integration/**/*.test.ts']`
- `package.json` 新增脚本：`"test:integration": "vitest run --config vitest.integration.config.ts"`
- CI（如有）建议执行顺序：
  1. `npm run test`（unit）
  2. `npm run test:integration`（web api）
  3. `npm run test:integration`（worker full workflow）

## 5. 风险与限制

- **LangGraph recursion limit**：章节多时可能触及 `recursionLimit: 120`。若 outline 返回 2 章、每章 2 sections，加上前后节点和多次循环，预估在 60~80 步，安全。
- **测试时长**：单次 full workflow E2E 预计 15~30 秒（取决于 mock 和 checkpoint IO）。设置 `testTimeout: 120000`。
- **数据库并发**：Worker E2E 与 Web API E2E 若并行跑可能冲突。建议 Worker full workflow 单独文件，且 CI 中串行执行。

## 6. 验收标准

- [ ] `apps/web/tests/integration/` 下 4 个 API 测试文件全部通过
- [ ] `apps/worker/tests/integration/full-workflow.e2e.test.ts` 通过，且验证 `APPROVED` 终态及章节、练习数据
- [ ] 不引入新的外部依赖（如 Redis、Docker、浏览器驱动）
- [ ] 测试可稳定重复运行（通过 `cleanDatabase` 保证隔离）
