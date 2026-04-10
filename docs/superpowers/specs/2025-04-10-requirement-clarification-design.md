# 需求澄清阶段设计

## 背景

当前教程生成流程中，当用户提供技能描述/岗位描述时，系统直接根据生成的 topic 进行搜索素材。这可能导致搜索结果与用户的真实需求存在偏差。

本设计在 research 阶段前增加**需求澄清阶段**，通过提问澄清和方案选择，确保搜索方向正确。

## 目标

1. 当输入为技能描述/岗位描述时，先进行需求澄清
2. 通过 AI 生成澄清问题，帮助用户明确需求
3. 基于用户回答，生成 2-3 个教程方案供选择
4. 方案确定后，再调用搜索接口获取素材

## 非目标

- 不修改纯 topic 输入的流程（直接搜索）
- 不替代现有的人工审核机制，而是作为前置步骤
- 不涉及大纲生成阶段的改动

## 方案

### 整体流程

```
generateTopic -> requirementClarification -> humanReview(需求澄清) -> 
  [用户选择方案后] -> research -> humanReview(素材审核) -> planner -> ...
```

### 新增 ReviewStage

```typescript
enum ReviewStage {
  REQUIREMENT_CLARIFICATION,  // 新增：需求澄清
  RESEARCH_REVIEW,
  OUTLINE_REVIEW,
  CHAPTER_REVIEW,
  EXERCISE_REVIEW,
}
```

### 新增 State 字段

```typescript
interface TutorialGenState {
  // ... 现有字段

  // 需求澄清阶段
  clarificationQuestions?: string[];     // AI 生成的澄清问题
  clarificationAnswers?: Record<string, string>;  // 用户回答
  proposedSchemes?: TutorialScheme[];    // 生成的方案列表
  selectedScheme?: TutorialScheme;       // 用户选择的方案
}

interface TutorialScheme {
  id: string;
  title: string;
  description: string;
  targetAudience: string;
  learningObjectives: string[];
  estimatedDuration: string;
  prerequisites: string[];
  searchKeywords: string[];  // 用于搜索的关键词
}
```

### 新增节点：requirementClarificationNode

**触发条件**：当 `skillDescription` 存在且非空时

**步骤 1：生成澄清问题**
- 使用 AI 分析 skillDescription + targetAudience
- 生成 3-5 个澄清问题（如难度级别、应用场景、重点方向等）
- 创建审核记录，等待用户回答

**步骤 2：接收回答，生成方案**
- 基于 skillDescription + 用户回答
- 生成 2-3 个不同的教程方案
- 每个方案包含：标题、描述、目标受众、学习目标、预估时长、先决条件、搜索关键词
- 创建审核记录，等待用户选择

**步骤 3：确定方案**
- 用户选择方案后，将 scheme 的搜索关键词传递给 researchNode
- 更新 state.selectedScheme

### researchNode 修改

接收来自 `selectedScheme.searchKeywords` 的搜索词（如果存在），否则按原有逻辑生成搜索查询。

### 人工审核界面数据

**需求澄清阶段**：
```json
{
  "stage": "REQUIREMENT_CLARIFICATION",
  "type": "questions",
  "questions": ["问题1", "问题2", ...],
  "skillDescription": "...",
  "targetAudience": "..."
}
```

**方案选择阶段**：
```json
{
  "stage": "REQUIREMENT_CLARIFICATION",
  "type": "schemes",
  "schemes": [
    {
      "id": "scheme-1",
      "title": "方案1标题",
      "description": "...",
      "learningObjectives": [...],
      "estimatedDuration": "...",
      "prerequisites": [...]
    }
  ],
  "clarificationAnswers": {...}
}
```

## 中断与恢复机制

利用 LangGraph 的 `interruptBefore` 机制实现等待用户输入：

```typescript
const workflow = new StateGraph(TutorialState)
  .addNode('generateTopic', topicGeneratorNode)
  .addNode('requirementClarification', requirementClarificationNode)
  .addNode('humanReview', humanReviewNode)
  // ... 其他节点
  .addEdge('generateTopic', 'requirementClarification')
  .addEdge('requirementClarification', 'humanReview')
  .addConditionalEdges('humanReview', routeAfterHumanReview)
  // ...
  .compile({ checkpointer, interruptBefore: ['humanReview'] });
```

### 等待用户回答时的状态

当 `requirementClarificationNode` 生成问题后，workflow 进入 `humanReview` 节点前被中断。此时：

```typescript
// 数据库状态
{
  "status": "PENDING_REVIEW",
  "currentReviewStage": "REQUIREMENT_CLARIFICATION",
  "pendingReviewId": "review-xxx",
  "clarificationQuestions": ["问题1", "问题2", ...],
  "clarificationAnswers": null,  // 等待填充
  "proposedSchemes": null
}

// generationReview 表
{
  "id": "review-xxx",
  "stage": "REQUIREMENT_CLARIFICATION",
  "action": null,  // 等待用户操作
  "reviewData": {
    "type": "questions",
    "questions": [...]
  }
}
```

### 恢复 workflow 的方式

用户提交回答后，通过 `resumeGraph` 触发 workflow 继续：

```typescript
// 1. 更新审核记录
await prisma.generationReview.update({
  where: { id: reviewId },
  data: {
    action: 'CLARIFICATION_ANSWERED',  // 自定义 action
    reviewData: {
      ...existingData,
      answers: { question1: '回答1', ... }
    }
  }
});

// 2. 恢复 workflow
await graph.invoke(null, { configurable: { thread_id: generationId } });
```

## 数据流

### 阶段 1：生成并展示澄清问题

```
1. requirementClarificationNode 检测到没有 clarificationQuestions
2. 调用 AI 生成问题
3. 创建 generationReview 记录 (action=null)
4. 返回 state: { clarificationQuestions: [...] }
5. workflow 中断在 humanReview 前
6. API 返回当前状态给前端
7. 前端展示问题表单
```

### 阶段 2：用户提交回答

```
1. 用户填写并提交回答
2. API 更新 review 记录 (action='CLARIFICATION_ANSWERED')
3. 调用 graph.invoke() 恢复 workflow
4. humanReviewNode 检测到 CLARIFICATION_ANSWERED
5. 更新 state: { clarificationAnswers: {...} }
6. 路由回 requirementClarificationNode
```

### 阶段 3：生成并展示方案

```
1. requirementClarificationNode 检测到已有 answers，但没有 proposedSchemes
2. 调用 AI 生成方案
3. 创建新的 generationReview 记录
4. 返回 state: { proposedSchemes: [...] }
5. workflow 中断在 humanReview 前
6. 前端展示方案卡片列表
```

### 阶段 4：用户选择方案

```
1. 用户选择方案并提交
2. API 更新 review 记录 (action='SCHEME_SELECTED')
3. 调用 graph.invoke() 恢复 workflow
4. humanReviewNode 检测到 SCHEME_SELECTED
5. 更新 state: { selectedScheme: {...} }
6. 路由到 researchNode
7. 进入常规素材搜索流程
```

## UI 设计

### 页面结构

需求澄清作为独立页面 `/generations/:id/clarification`，包含两种视图：

### 视图 1：澄清问题表单

```
+----------------------------------------------------------+
|  教程生成 - 需求澄清                        [步骤 1/2]   |
+----------------------------------------------------------+
|                                                          |
|  基于您的技能描述，我们需要了解一些信息：                |
|                                                          |
|  ┌──────────────────────────────────────────────────┐   |
|  | 技能描述：                                         |   |
|  | "帮助前端开发者掌握 React 性能优化..."              |   |
|  └──────────────────────────────────────────────────┘   |
|                                                          |
|  请回答以下问题（帮助 AI 生成更精准的教程）：            |
|                                                          |
|  1. 您希望教程的难度级别是？                           |
|     ○ 入门（基础概念）                                  |
|     ○ 进阶（实战技巧）                                  |
|     ● 高级（深入原理 + 最佳实践）                       |
|                                                          |
|  2. 主要应用场景是？                                   |
|     [企业内部系统    ]                                  |
|                                                          |
|  3. 需要重点覆盖哪些方向？（可多选）                   |
|     □ 渲染优化                                         |
|     ■ 状态管理优化                                     |
|     □ 打包优化                                         |
|     □ 网络优化                                         |
|                                                          |
|  [ 跳过此步 ]            [ 提交回答 ]                   |
|                                                          |
+----------------------------------------------------------+
```

**组件说明**：
- **问题类型**：单选、多选、文本输入
- **跳过功能**：允许用户跳过澄清，直接使用原始 skillDescription 生成方案
- **进度指示**：显示当前是第 1/2 步

### 视图 2：方案选择

```
+----------------------------------------------------------+
|  教程生成 - 选择方案                        [步骤 2/2]   |
+----------------------------------------------------------+
|                                                          |
|  基于您的回答，我们为您生成了以下方案：                  |
|                                                          |
|  +-------------------+  +-------------------+  +--------+|
|  | 方案 A            |  | 方案 B            |  | 方案 C||
|  |                   |  |                   |  |        ||
|  | [性能优化实战]    |  | [理论+实践]       |  | [精简] ||
|  |                   |  |                   |  |        ||
|  | 适合：高级工程师  |  | 适合：初中级      |  | 适合： ||
|  |                   |  |                   |  | 紧急   ||
|  | • 渲染优化深度    |  | • 完整知识体系    |  | 上线   ||
|  |   解析            |  | • 渐进式学习      |  |        ||
|  | • 真实案例剖析    |  | • 大量示例代码    |  | • 核心 ||
|  | • 性能监控工具    |  |                   |  |   要点 ||
|  |   使用            |  | 预估：8 小时      |  |        ||
|  |                   |  |                   |  | 预估： ||
|  | 预估：12 小时     |  | 先决条件：React   |  | 3 小时 ||
|  |                   |  | 基础              |  |        ||
|  | 先决条件：React   |  |                   |  | 先决： ||
|  | 进阶知识          |  |                   |  | 基础   ||
|  |                   |  |                   |  |        ||
|  |    [查看详情]     |  |    [查看详情]     |  |[查看] ||
|  |                   |  |                   |  |        ||
|  +-------------------+  +-------------------+  +--------+|
|           ○                  ●                  ○       |
|                                                          |
|  [ 重新生成方案 ]                       [ 确认选择 ]    |
|                                                          |
+----------------------------------------------------------+
```

**组件说明**：
- **方案卡片**：展示标题、适合人群、亮点、预估时长、先决条件
- **单选**：用户只能选择一个方案
- **查看详情**：展开显示完整的学习目标和搜索关键词
- **重新生成**：最多 3 次重新生成机会

### 组件接口定义

```typescript
// 问题表单组件
interface ClarificationFormProps {
  questions: ClarificationQuestion[];
  skillDescription: string;
  onSubmit: (answers: Record<string, string>) => void;
  onSkip: () => void;
}

interface ClarificationQuestion {
  id: string;
  text: string;
  type: 'single_choice' | 'multiple_choice' | 'text';
  options?: { value: string; label: string }[];
  required?: boolean;
}

// 方案选择组件
interface SchemeSelectionProps {
  schemes: TutorialScheme[];
  answers: Record<string, string>;
  onSelect: (schemeId: string) => void;
  onRegenerate: () => void;
  regenerateCount: number;
  maxRegenerations: number;
}
```

### 状态流转 UI 展示

```
用户操作                    系统状态                    UI 展示
─────────────────────────────────────────────────────────────────
创建任务                    RESEARCHING                 加载中...
↓
生成问题后                  PENDING_REVIEW              显示问题表单
(stage=CLARIFICATION)       (subStage=QUESTIONS)
↓
提交回答
↓
生成方案后                  PENDING_REVIEW              显示方案选择
                            (subStage=SCHEMES)
↓
选择方案
↓
搜索素材中                  RESEARCHING                 加载中...
↓
搜索完成                    PENDING_REVIEW              显示素材审核
(stage=RESEARCH_REVIEW)
```

## API 变更

### 获取当前澄清状态

```http
GET /api/generations/:id/clarification

Response 200:
{
  "stage": "questions",  // 'questions' | 'schemes' | 'completed'
  "questions": [
    { "id": "q1", "text": "...", "type": "single_choice", "options": [...] }
  ],
  "answers": { "q1": "answer1" },  // 已回答的内容（如果有）
  "schemes": [...],  // 已生成的方案（如果有）
  "selectedScheme": null  // 已选择的方案（如果有）
}
```

### 提交澄清回答

```http
POST /api/generations/:id/clarification/answers
Content-Type: application/json

{
  "answers": {
    "q1": "answer1",
    "q2": "answer2"
  }
}

Response 200:
{
  "success": true,
  "status": "PENDING_REVIEW",
  "message": "回答已提交，正在生成方案..."
}
```

### 跳过澄清

```http
POST /api/generations/:id/clarification/skip

Response 200:
{
  "success": true,
  "message": "已跳过澄清，正在生成方案..."
}
```

### 选择方案

```http
POST /api/generations/:id/clarification/select-scheme
Content-Type: application/json

{
  "schemeId": "scheme-1"
}

Response 200:
{
  "success": true,
  "status": "RESEARCHING",
  "message": "方案已选择，开始搜索素材..."
}
```

### 重新生成方案

```http
POST /api/generations/:id/clarification/regenerate

Response 200:
{
  "success": true,
  "remainingAttempts": 2,
  "message": "正在重新生成方案..."
}
```

## 错误处理

1. **AI 生成问题失败**：回退到默认问题列表
2. **用户回答不完整**：允许部分回答，继续流程
3. **AI 生成方案失败**：回退到单方案（基于原始 skillDescription）
4. **用户拒绝所有方案**：允许重新生成方案（最多 3 次）

## 幂等性

- 如果 `clarificationQuestions` 已存在且用户未回答，跳过问题生成
- 如果 `proposedSchemes` 已存在且用户未选择，跳过方案生成
- 如果 `selectedScheme` 已存在，直接返回进入 research

## 实现顺序

1. 更新 Prisma schema（新增 ReviewStage）
2. 更新 state.ts（新增 clarification 相关字段）
3. 实现 requirementClarificationNode
4. 更新 researchNode（支持从 scheme 获取关键词）
5. 更新 humanReviewNode（处理 REQUIREMENT_CLARIFICATION 阶段）

### humanReviewNode 处理逻辑

新增对 `REQUIREMENT_CLARIFICATION` 阶段的处理：

```typescript
// 扩展 ReviewAction 或自定义 clarificationAction
interface ReviewData {
  type: 'questions' | 'schemes';
  questions?: ClarificationQuestion[];
  answers?: Record<string, string>;
  schemes?: TutorialScheme[];
  clarificationAction?: 'CLARIFICATION_ANSWERED' | 'SCHEME_SELECTED' | 'SKIP_CLARIFICATION' | 'REGENERATE_SCHEMES';
}

// 路由逻辑
function routeAfterHumanReview(state: TutorialGenState): string {
  switch (state.currentReviewStage) {
    case ReviewStage.REQUIREMENT_CLARIFICATION: {
      const review = await prisma.generationReview.findUnique({
        where: { id: state.pendingReviewId }
      });
      const action = review?.reviewData?.clarificationAction;
      
      if (action === 'CLARIFICATION_ANSWERED' || action === 'SKIP_CLARIFICATION') {
        // 用户已回答，回去生成方案
        return 'requirementClarification';
      } else if (action === 'SCHEME_SELECTED') {
        // 用户已选方案，进入搜索
        return 'research';
      } else if (action === 'REGENERATE_SCHEMES') {
        // 重新生成方案
        return 'requirementClarification';
      }
      return 'requirementClarification'; // 默认
    }
    case ReviewStage.RESEARCH_REVIEW:
      return 'planner';
    // ... 其他阶段
  }
}

// handleApprove 处理
async function handleApprove(...) {
  switch (stage) {
    case ReviewStage.REQUIREMENT_CLARIFICATION: {
      const action = review.reviewData?.clarificationAction;
      if (action === 'SCHEME_SELECTED') {
        // 提取选中的方案
        const selectedScheme = review.reviewData?.selectedScheme;
        updateData.selectedScheme = selectedScheme;
        nextStatus = GenerationStatus.RESEARCHING;
      }
      break;
    }
    // ... 其他阶段
  }
}
```
6. 更新 graph.ts（插入新节点和路由）
7. 实现 API 端点
8. 测试验证

## 权衡与决策

| 决策 | 选项 A | 选项 B | 选择 | 理由 |
|------|--------|--------|------|------|
| 澄清时机 | topic 生成后立即 | research 之前 | A | 尽早明确需求，避免无效搜索 |
| 问题数量 | 固定 3 个 | 动态 3-5 个 | 动态 | 根据 skillDescription 复杂度自适应 |
| 方案数量 | 固定 2 个 | 2-3 个 | 2-3 | 给用户选择空间但不过多 |
| 用户交互次数 | 1 次（问答+方案一起） | 2 次（先问答，后方案） | 2 次 | 分步更清晰，降低认知负担 |

## 未解决问题

无

## 附录

### Prompt 设计

**生成澄清问题 Prompt**：
```
基于以下技能描述和目标受众，生成 3-5 个澄清问题，帮助明确教程的具体方向：

技能描述：{skillDescription}
目标受众：{targetAudience}

问题应该涵盖：
- 难度级别偏好
- 主要应用场景
- 重点技能方向
- 时间投入预期
- 先决条件假设

输出格式：JSON 数组，每个问题包含 id 和 text
```

**生成方案 Prompt**：
```
基于以下信息，生成 2-3 个不同的教程方案：

技能描述：{skillDescription}
目标受众：{targetAudience}
用户回答：{clarificationAnswers}

每个方案应该包含：
- title: 方案标题
- description: 方案描述
- targetAudience: 具体目标受众
- learningObjectives: 学习目标数组
- estimatedDuration: 预估学习时长
- prerequisites: 先决条件数组
- searchKeywords: 用于搜索的关键词数组

输出格式：JSON 数组
```
