# Worker 集成测试设计文档

## 1. 背景

当前 apps/worker 的集成测试已经覆盖了一些基本场景，但缺少对完整节点流转、人工审核各种分支的系统性测试。特别是用户反馈的 `processResumeJob` 中调用 `graph.invoke` 后节点没有执行的问题，需要通过完整的集成测试来覆盖和验证。

## 2. 测试目标

1. **完整覆盖 LangGraph 工作流的所有节点流转路径**
2. **覆盖人工审核的所有阶段和动作（approve/reject/regenerate）**
3. **覆盖需求澄清阶段的完整生命周期**
4. **覆盖异常场景和边界条件**
5. **验证 checkpoint 恢复机制的正确性**

## 3. 节点流转图

```
START
  ↓
generateTopic
  ↓
requirementClarification ─────────────────────────┐
  │ (无skillDescription)                            │
  ↓ (有问题无回答)                                  │
humanReview (REQUIREMENT_CLARIFICATION)           │
  │ (CLARIFICATION_ANSWERED/SKIP_CLARIFICATION)     │
  ↓                                               │
requirementClarification (生成方案)                │
  │                                               │
  ↓ (有方案无选择)                                 │
humanReview (REQUIREMENT_CLARIFICATION)           │
  │ (SCHEME_SELECTED)                              │
  ↓ (选择方案后)                                   │
research ◄────────────────────────────────────────┘
  ↓
humanReview (RESEARCH_REVIEW)
  │ (approve)         │ (reject)      │ (regenerate)
  ↓                   ↓               ↓
planner           END(REJECTED)    research
  ↓
plannerReviewer
  │ (approve)         │ (revise)
  ↓                   ↓
writer           planner
  ↓
... (章节循环)
  ↓
validator
  │ (finish)          │ (revise)
  ↓                   ↓
humanReview      writer
(CHAPTER_REVIEW)
  │
  ↓ (最后一章approve)
humanReview
(EXERCISE_REVIEW)
  │ (approve)
  ↓
END(APPROVED)
```

## 4. 测试用例设计

### 4.1 需求澄清阶段 (Clarification)

#### 4.1.1 跳过澄清（无 skillDescription）
**测试名称**: `should skip clarification when no skillDescription provided`

**前置条件**:
- 创建 generation，不带 skillDescription

**执行步骤**:
1. 调用 processJob

**期望结果**:
- 直接到达 RESEARCH_REVIEW 阶段
- 没有经过 clarificationQuestions 生成

#### 4.1.2 生成澄清问题
**测试名称**: `should generate clarification questions and pause for human review`

**前置条件**:
- 创建 generation，带 skillDescription

**执行步骤**:
1. 调用 processJob

**期望结果**:
- generation.status = PENDING_REVIEW
- generation.currentReviewStage = REQUIREMENT_CLARIFICATION
- generation.clarificationQuestions 已保存
- checkpoint 中有 pendingReviewId

#### 4.1.3 用户回答后继续
**测试名称**: `should continue to generate schemes after user answers`

**前置条件**:
- generation 状态为 PENDING_REVIEW
- currentReviewStage = REQUIREMENT_CLARIFICATION
- clarificationQuestions 已生成

**执行步骤**:
1. 更新 generation.clarificationAnswers
2. 创建 review 记录，action 为 APPROVE，clarificationAction 为 CLARIFICATION_ANSWERED
3. 调用 processResumeJob

**期望结果**:
- clarificationAnswers 同步到 checkpoint
- 生成 proposedSchemes
- 再次进入 PENDING_REVIEW 等待选择

#### 4.1.4 选择方案后进入研究
**测试名称**: `should proceed to research after scheme selected`

**前置条件**:
- generation 有 proposedSchemes

**执行步骤**:
1. 更新 generation.selectedScheme
2. 创建 review 记录，clarificationAction 为 SCHEME_SELECTED
3. 调用 processResumeJob

**期望结果**:
- 进入 RESEARCHING 阶段
- 开始执行 research 节点

#### 4.1.5 重新生成方案
**测试名称**: `should regenerate schemes when requested`

**前置条件**:
- generation 有 clarificationAnswers
- 已生成过 proposedSchemes

**执行步骤**:
1. 创建 review 记录，action 为 REGENERATE
2. 调用 processResumeJob

**期望结果**:
- proposedSchemes 被清除
- 重新生成方案
- clarificationAttempts 递增

### 4.2 节点流转测试

#### 4.2.1 完整流程（无人工干预）
**测试名称**: `should complete full workflow with all approvals`

**说明**: 由于 humanReview 节点会中断，此测试需要多次 resume

**执行步骤**:
1. 创建 generation
2. processJob → 在第一个 humanReview 中断
3. 创建 approve review → processResumeJob → 在下一个 humanReview 中断
4. 重复直到完成

**期望结果**:
- 每个阶段正确执行
- 最终状态为 APPROVED

#### 4.2.2 PlannerReviewer 循环
**测试名称**: `should loop back to planner when outline needs revision`

**前置条件**:
- 执行到 OUTLINE_REVIEW 阶段

**执行步骤**:
1. 创建 review 记录，action 为 REGENERATE
2. 调用 processResumeJob

**期望结果**:
- 回到 planner 节点重新生成大纲
- 不进入 writer

#### 4.2.3 多章节写作循环
**测试名称**: `should process all chapters sequentially`

**前置条件**:
- 大纲已批准
- 有多章内容

**执行步骤**:
1. 依次批准每章

**期望结果**:
- currentChapterIndex 正确递增
- 每章完成后创建 CHAPTER_REVIEW 记录
- 最后一章完成后进入 EXERCISE_REVIEW

#### 4.2.4 Validator 失败回退
**测试名称**: `should return to writer when validation fails`

**前置条件**:
- 章节内容已生成
- validator 检测到问题

**执行步骤**:
1. mock validator 返回需要修订
2. 执行 workflow

**期望结果**:
- 回到 writer 节点
- revisionAttempts 记录

### 4.3 人工审核测试矩阵

#### 4.3.1 RESEARCH_REVIEW

| 动作 | 测试名称 | 期望状态 |
|-----|---------|---------|
| APPROVE | `should approve research and proceed to planning` | PLANNING |
| REJECT | `should reject research and terminate workflow` | REJECTED |
| REGENERATE | `should regenerate research and keep researching` | RESEARCHING |

#### 4.3.2 OUTLINE_REVIEW

| 动作 | 测试名称 | 期望状态 |
|-----|---------|---------|
| APPROVE | `should approve outline and proceed to writing` | WRITING |
| REJECT | `should reject outline and terminate workflow` | REJECTED |
| REGENERATE | `should regenerate outline and return to planner` | PLANNING |

#### 4.3.3 CHAPTER_REVIEW（非最后一章）

| 动作 | 测试名称 | 期望状态 |
|-----|---------|---------|
| APPROVE | `should approve chapter and proceed to next chapter` | WRITING (index+1) |
| REJECT | `should reject chapter and terminate workflow` | REJECTED |
| REGENERATE | `should regenerate chapter and reset chapter content` | WRITING (same index) |

#### 4.3.4 CHAPTER_REVIEW（最后一章）

| 动作 | 测试名称 | 期望状态 |
|-----|---------|---------|
| APPROVE | `should approve last chapter and proceed to exercises` | GENERATING_EXERCISES |
| REJECT | `should reject chapter and terminate workflow` | REJECTED |
| REGENERATE | `should regenerate last chapter` | WRITING (same index) |

#### 4.3.5 EXERCISE_REVIEW

| 动作 | 测试名称 | 期望状态 |
|-----|---------|---------|
| APPROVE | `should approve exercises and complete workflow` | APPROVED |
| REJECT | `should reject exercises and terminate workflow` | REJECTED |
| REGENERATE | `should regenerate exercises` | GENERATING_EXERCISES |

#### 4.3.6 REQUIREMENT_CLARIFICATION

| 动作 | 测试名称 | 期望状态 |
|-----|---------|---------|
| CLARIFICATION_ANSWERED | `should continue to generate schemes` | PENDING_REVIEW (等待方案) |
| SCHEME_SELECTED | `should proceed to research with selected scheme` | RESEARCHING |
| SKIP_CLARIFICATION | `should skip clarification and go to research` | RESEARCHING |
| REGENERATE_SCHEMES | `should clear schemes and regenerate` | PENDING_REVIEW (重新生成) |

### 4.4 Resume Job 专项测试

#### 4.4.1 Checkpoint 数据同步
**测试名称**: `should sync all clarification data from database to checkpoint on resume`

**验证点**:
- clarificationAnswers 从 DB 同步到 checkpoint
- clarificationQuestions 从 DB 同步到 checkpoint
- proposedSchemes 从 DB 同步到 checkpoint
- selectedScheme 从 DB 同步到 checkpoint
- currentReviewStage 从 review 记录同步到 checkpoint
- pendingReviewId 正确设置

#### 4.4.2 Graph 恢复执行
**测试名称**: `should correctly resume graph execution from interrupted point`

**关键问题验证**:
- graph.invoke 正确加载更新后的 checkpoint
- 从 humanReview 节点继续执行
- 不是从 START 重新开始

**可能的问题和测试点**:
1. **Checkpoint 格式问题**: 验证 checkpoint 格式符合 LangGraph 要求
2. **State 恢复问题**: 验证所有必要字段都在 checkpoint.channel_values 中
3. **Node 路由问题**: 验证 routeAfterHumanReview 正确执行

#### 4.4.3 多次 Resume 序列
**测试名称**: `should handle sequential resume operations correctly`

**执行步骤**:
1. 第1次 processJob → 中断
2. 第1次 processResumeJob → 继续 → 中断
3. 第2次 processResumeJob → 继续 → 中断
4. ...直到完成

**期望结果**:
- 每次 resume 都从正确的断点继续
- 状态正确更新

### 4.5 异常场景测试

#### 4.5.1 数据库错误
- `should handle P2025 error when generation is deleted`
- `should handle database connection error`
- `should handle unique constraint violation`

#### 4.5.2 LLM 调用失败
- `should handle LLM timeout`
- `should handle LLM rate limit`
- `should handle invalid LLM response format`

#### 4.5.3 Checkpoint 损坏
- `should handle corrupted checkpoint state`
- `should handle missing checkpoint on resume`

#### 4.5.4 并发场景
- `should handle concurrent job processing for same generation`
- `should handle race condition in resume operations`

## 5. Mock 策略

### 5.1 LLM 调用 Mock

```typescript
// 需要为不同节点提供不同的 mock 响应
vi.mock("@agent/shared", async () => {
  return {
    // clarification 节点
    createAnthropicClient: vi.fn().mockImplementation(() => ({
      invoke: vi.fn().mockImplementation((prompt: string) => {
        if (prompt.includes('澄清问题')) {
          return { content: JSON.stringify([...]) };
        }
        if (prompt.includes('教程方案')) {
          return { content: JSON.stringify([...]) };
        }
        // ... 其他场景
      }),
    })),
  };
});
```

### 5.2 数据库状态 Mock

对于需要多次 resume 的测试，需要：
1. 在每次 resume 前正确设置数据库状态
2. 验证 checkpoint 被正确更新
3. 模拟真实的用户操作流程

## 6. 关键问题排查测试

针对用户提到的 `processResumeJob` 中 `graph.invoke` 后节点没有执行的问题，设计以下专项测试：

### 6.1 Checkpoint 格式验证
```typescript
it('should have valid checkpoint format for LangGraph', async () => {
  // 验证 checkpoint 结构符合 LangGraph 要求
  const checkpoint = await prisma.langGraphCheckpoint.findUnique({...});
  const state = JSON.parse(checkpoint.state);
  
  expect(state).toHaveProperty('ts');
  expect(state).toHaveProperty('channel_values');
  expect(state.channel_values).toHaveProperty('generationId');
  expect(state.channel_values).toHaveProperty('status');
  // ... 其他必需字段
});
```

### 6.2 节点执行追踪
```typescript
it('should execute nodes in correct order after resume', async () => {
  // 通过 mock 追踪节点执行
  const executedNodes: string[] = [];
  
  // 在每个节点 mock 中记录执行
  // 验证 resume 后执行的节点顺序
});
```

### 6.3 State 传递验证
```typescript
it('should pass correct state to graph after resume', async () => {
  // 验证 graph.invoke 被调用时的参数
  // 验证 checkpoint 被正确加载
});
```

## 7. 测试文件结构建议

```
apps/worker/tests/integration/
├── setup.ts                    # 测试配置（已有）
├── worker.integration.test.ts  # 基础测试（已有）
├── clarification.test.ts       # 需求澄清阶段测试
├── node-flow.test.ts           # 节点流转测试
├── human-review.test.ts        # 人工审核测试
├── resume-job.test.ts          # Resume Job 专项测试
├── error-cases.test.ts         # 异常场景测试
└── helpers.ts                  # 测试辅助函数
```

## 8. 实施优先级

1. **P0**: 基础流转测试（4.2.1 完整流程）
2. **P0**: Resume Job 数据同步测试（4.4.1）
3. **P1**: 人工审核各阶段测试（4.3.x）
4. **P1**: 需求澄清阶段测试（4.1.x）
5. **P2**: 异常场景测试（4.5.x）
6. **P2**: 并发测试（4.5.4）
