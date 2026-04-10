# 技能描述创建任务功能实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 允许用户通过输入技能描述或岗位描述创建任务，由AI自动生成课程主题

**Architecture:** 在数据库新增 `skillDescription` 字段存储用户输入，在 research 节点第一步调用 Claude API 根据技能描述生成课程标题，更新到 `topic` 字段。UI 表单改为只输入技能描述和目标受众。

**Tech Stack:** Next.js, Prisma, PostgreSQL, BullMQ, Claude API, TypeScript, React

---

## 文件结构

| 文件 | 类型 | 说明 |
|------|------|------|
| `packages/shared/prisma/schema.prisma` | 修改 | 新增 `skillDescription` 字段到 `TutorialGeneration` 模型 |
| `packages/shared/src/agents/prompts/topic-generator.ts` | 创建 | AI生成课程主题的 prompt 模板 |
| `packages/shared/src/agents/nodes/topic-generator.ts` | 创建 | 调用AI生成课程主题的节点逻辑 |
| `packages/shared/src/agents/graph.ts` | 修改 | 在 research 节点前插入 topic-generator 节点 |
| `packages/shared/src/agents/state.ts` | 修改 | 新增 `skillDescription` 到 state 类型定义 |
| `apps/web/app/api/generate/route.ts` | 修改 | 接受 `skillDescription`，移除 `topic` 必填验证 |
| `apps/web/app/page.tsx` | 修改 | 表单改为技能描述输入框，隐藏课程主题输入 |
| `apps/worker/src/index.ts` | 修改 | 任务处理器传入 skillDescription |

---

## Task 1: 数据库 Schema 修改

**Files:**
- Modify: `packages/shared/prisma/schema.prisma:252-295`

- [ ] **Step 1: 添加 skillDescription 字段到 TutorialGeneration 模型**

```prisma
model TutorialGeneration {
  id              String            @id @default(cuid())
  topic           String
  targetAudience  String            @default("developers")
  status          GenerationStatus  @default(RESEARCHING)

  // 新增：技能描述/岗位描述
  skillDescription String?           // 用户输入的技能或岗位描述

  // ... 其余字段保持不变
}
```

- [ ] **Step 2: 生成并执行数据库迁移**

```bash
cd packages/shared
npx prisma migrate dev --name add_skill_description
```

Expected: Migration created and applied successfully

- [ ] **Step 3: 重新生成 Prisma Client**

```bash
npx prisma generate
```

Expected: Client generated successfully

- [ ] **Step 4: Commit**

```bash
git add packages/shared/prisma/
git commit -m "feat: add skillDescription field to TutorialGeneration model"
```

---

## Task 2: 创建 AI 生成课程主题的 Prompt

**Files:**
- Create: `packages/shared/src/agents/prompts/topic-generator.ts`

- [ ] **Step 1: 创建 prompt 文件**

```typescript
export function generateTopicPrompt(skillDescription: string, targetAudience: string): string {
  return `根据以下技能描述或岗位描述，生成一个简洁、有吸引力的课程主题（标题）。

技能描述/岗位描述：
${skillDescription}

目标受众：${targetAudience}

要求：
1. 课程主题应该准确反映技能描述的核心内容
2. 标题长度控制在 20-50 个字符之间
3. 语言风格适合目标受众
4. 避免使用过于技术化的缩写，除非是广为人知的术语
5. 标题应该具有吸引力，让人一眼就知道这门课程教什么

请直接返回课程主题，不要包含任何解释或额外内容。只返回一个字符串。`;
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/shared/src/agents/prompts/topic-generator.ts
git commit -m "feat: add topic generation prompt"
```

---

## Task 3: 创建 Topic Generator 节点

**Files:**
- Create: `packages/shared/src/agents/nodes/topic-generator.ts`
- Modify: `packages/shared/src/agents/nodes/index.ts`

- [ ] **Step 1: 创建 topic-generator.ts**

```typescript
import { createAnthropicClient } from '../../core/anthropic-client.js';
import { generateTopicPrompt } from '../prompts/topic-generator.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient } from '@prisma/client';

const model = createAnthropicClient({ temperature: 0.3 });

let prisma: PrismaClient | undefined;

export function setTopicGeneratorPrisma(client: PrismaClient) {
  prisma = client;
}

export async function topicGeneratorNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Starting topic generation node');

  if (!prisma) {
    throw new Error('Prisma client not set. Call setTopicGeneratorPrisma() before running the graph.');
  }

  try {
    // 如果已经有 topic（非空且不是占位符），跳过生成
    if (state.topic && state.topic.trim().length > 0 && !state.topic.startsWith('自动生成')) {
      logger.info({ topic: state.topic, generationId: state.generationId }, 'Topic already exists, skipping generation');
      return {};
    }

    // 获取 skillDescription
    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id: state.generationId },
      select: { skillDescription: true, targetAudience: true },
    });

    if (!generation?.skillDescription) {
      logger.warn({ generationId: state.generationId }, 'No skillDescription found, cannot generate topic');
      throw new Error('技能描述不能为空');
    }

    // 调用 AI 生成主题
    const prompt = generateTopicPrompt(generation.skillDescription, generation.targetAudience);
    const response = await model.invoke(prompt);
    const generatedTopic = (response.content as string).trim().replace(/^["']|["']$/g, '');

    // 验证生成的主题
    if (!generatedTopic || generatedTopic.length < 5) {
      throw new Error('生成的课程主题太短或为空');
    }

    logger.info({ topic: generatedTopic, generationId: state.generationId }, 'Generated topic from skill description');

    // 更新数据库中的 topic
    await prisma.tutorialGeneration.update({
      where: { id: state.generationId },
      data: { topic: generatedTopic },
    });

    return { topic: generatedTopic };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Topic generation failed');
    throw error;
  }
}
```

- [ ] **Step 2: 导出节点**

修改 `packages/shared/src/agents/nodes/index.ts`，添加导出：

```typescript
export { topicGeneratorNode, setTopicGeneratorPrisma } from './topic-generator.js';
```

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/agents/nodes/
git commit -m "feat: add topic generator node"
```

---

## Task 4: 修改 State 类型定义

**Files:**
- Modify: `packages/shared/src/agents/state.ts`

- [ ] **Step 1: 在 TutorialGenState 接口添加 skillDescription**

```typescript
export interface TutorialGenState {
  // 基础信息
  generationId: string;
  topic: string;
  targetAudience: string;
  skillDescription?: string;  // 新增：技能描述

  // ... 其余字段保持不变
}
```

- [ ] **Step 2: 更新 StateSchema**

```typescript
export const StateSchema = {
  generationId: { value: null },
  topic: { value: null },
  targetAudience: { value: null },
  skillDescription: { value: null },  // 新增
  // ... 其余字段保持不变
};
```

- [ ] **Step 3: 更新 createInitialState 函数**

```typescript
export function createInitialState(
  generationId: string,
  topic: string,
  targetAudience: string,
  skillDescription?: string  // 新增参数
): TutorialGenState {
  return {
    generationId,
    topic,
    targetAudience,
    skillDescription,
    currentChapterIndex: 0,
    status: GenerationStatus.RESEARCHING,
    revisionAttempts: {},
  };
}
```

- [ ] **Step 4: Commit**

```bash
git add packages/shared/src/agents/state.ts
git commit -m "feat: add skillDescription to state types"
```

---

## Task 5: 修改 LangGraph 流程

**Files:**
- Modify: `packages/shared/src/agents/graph.ts`

- [ ] **Step 1: 导入 topicGeneratorNode**

在 imports 部分添加：

```typescript
import { topicGeneratorNode, setTopicGeneratorPrisma } from './nodes/topic-generator.js';
```

- [ ] **Step 2: 更新工作流，在 research 前插入 topic generator**

```typescript
// 构建工作流
const workflow = new StateGraph(StateSchema)
  .addNode('generate_topic', topicGeneratorNode)  // 新增节点
  .addNode('research', researchNode)
  .addNode('plan', planNode)
  .addNode('human_review', humanReviewNode)
  .addNode('write', writeNode)
  .addNode('validate', validateNode);

// 定义边
workflow
  .addEdge('__start__', 'generate_topic')  // 从生成主题开始
  .addEdge('generate_topic', 'research')   // 主题生成后进入研究
  .addConditionalEdges('research', routeAfterResearch)
  // ... 其余边保持不变
```

- [ ] **Step 3: 设置 topic generator 的 prisma 客户端**

在 `buildTutorialGraph` 函数中添加：

```typescript
export function buildTutorialGraph(prisma: PrismaClient) {
  // 设置各节点的 prisma 客户端
  setResearchPrisma(prisma);
  setPlannerPrisma(prisma);
  setWriterPrisma(prisma);
  setValidatorPrisma(prisma);
  setHumanReviewPrisma(prisma);
  setTopicGeneratorPrisma(prisma);  // 新增

  // ... 其余代码保持不变
}
```

- [ ] **Step 4: Commit**

```bash
git add packages/shared/src/agents/graph.ts
git commit -m "feat: integrate topic generator into workflow"
```

---

## Task 6: 修改 API 端点

**Files:**
- Modify: `apps/web/app/api/generate/route.ts`

- [ ] **Step 1: 修改请求 schema**

```typescript
const generateRequestSchema = z.object({
  skillDescription: z.string().min(10, '技能描述至少需要10个字符').max(2000, '技能描述不能超过2000字符'),
  targetAudience: z.string().min(1, '目标受众不能为空').max(100, '目标受众不能超过100字符'),
});
```

- [ ] **Step 2: 修改数据库创建逻辑**

```typescript
const generation = await prisma.tutorialGeneration.create({
  data: {
    topic: '自动生成中...',  // 临时占位符，将由AI生成
    skillDescription: validated.skillDescription,
    targetAudience: validated.targetAudience,
    status: GenerationStatus.RESEARCHING,
  },
});
```

- [ ] **Step 3: 修改队列任务数据**

```typescript
await generationQueue.add(
  'generate-tutorial',
  {
    generationId: generation.id,
    topic: generation.topic,
    targetAudience: validated.targetAudience,
    skillDescription: validated.skillDescription,  // 新增
  },
  {
    jobId: generation.id,
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
  }
);
```

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/api/generate/route.ts
git commit -m "feat: update generate API to accept skillDescription"
```

---

## Task 7: 修改 Worker 处理器

**Files:**
- Modify: `apps/worker/src/index.ts`

- [ ] **Step 1: 找到任务处理器，更新参数传递**

```typescript
// 在 processJob 函数中，更新 state 创建
const state = createInitialState(
  generationId,
  job.data.topic,
  job.data.targetAudience,
  job.data.skillDescription  // 新增
);
```

- [ ] **Step 2: Commit**

```bash
git add apps/worker/src/index.ts
git commit -m "feat: pass skillDescription to state in worker"
```

---

## Task 8: 修改前端 UI

**Files:**
- Modify: `apps/web/app/page.tsx`

- [ ] **Step 1: 修改状态变量**

```typescript
// 移除 topic 状态
// const [topic, setTopic] = useState("");

// 添加 skillDescription 状态
const [skillDescription, setSkillDescription] = useState("");
const [targetAudience, setTargetAudience] = useState("developers");
```

- [ ] **Step 2: 修改表单输入**

```typescript
<div>
  <label className="block text-sm font-medium text-gray-700 mb-1">
    技能描述 / 岗位描述
  </label>
  <textarea
    value={skillDescription}
    onChange={(e) => setSkillDescription(e.target.value)}
    placeholder="描述你想学习的技能或岗位需求，例如：需要掌握React前端开发，能够独立开发电商后台管理系统"
    className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
    rows={4}
    required
  />
  <p className="text-xs text-gray-500 mt-1">
    AI 将根据描述自动生成课程主题
  </p>
</div>
```

- [ ] **Step 3: 修改提交处理函数**

```typescript
const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  setSubmitting(true);

  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        skillDescription,
        targetAudience,
      }),
    });

    const data = await res.json();
    if (res.ok) {
      showToast("任务创建成功", "success");
      setSkillDescription("");  // 清空技能描述
      fetchGenerations();
    } else if (res.status === 503) {
      showToast(data.error || "Worker 未运行，请联系管理员启动", "error");
    } else {
      showToast(data.error || "创建失败", "error");
    }
  } catch (err) {
    showToast("网络错误", "error");
  } finally {
    setSubmitting(false);
  }
};
```

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/page.tsx
git commit -m "feat: update UI to use skill description input"
```

---

## Task 9: 更新列表显示

**Files:**
- Modify: `apps/web/app/page.tsx`

- [ ] **Step 1: 修改任务列表项显示，添加技能描述提示**

在任务详情弹窗中显示技能描述：

```typescript
// 在任务详情部分添加
<div className="flex">
  <span className="w-20 text-gray-500">技能描述</span>
  <span className="text-gray-900 text-sm">
    {selectedGeneration.skillDescription || '未提供'}
  </span>
</div>
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/page.tsx
git commit -m "feat: display skill description in task detail"
```

---

## Task 10: 测试和验证

- [ ] **Step 1: 运行类型检查**

```bash
npm run typecheck
```

Expected: No TypeScript errors

- [ ] **Step 2: 构建项目**

```bash
npm run build
```

Expected: Build successful

- [ ] **Step 3: 启动开发环境进行手动测试**

```bash
npm run dev
```

测试步骤：
1. 打开 http://localhost:3000
2. 输入技能描述（如"需要学习React Hooks和状态管理"）
3. 点击"开始生成"
4. 检查任务列表中显示的任务
5. 等待 research 阶段完成
6. 验证课程主题已被自动生成

- [ ] **Step 4: Commit 任何修复**

```bash
git add -A
git commit -m "fix: address any type errors or build issues"
```

---

## 自检查清单

**Spec 覆盖：**
- [x] 新增 skillDescription 字段 - Task 1
- [x] UI 只输入技能描述 - Task 8
- [x] AI 自动生成课程主题 - Task 2, 3, 4, 5
- [x] 数据库迁移 - Task 1
- [x] API 修改 - Task 6, 7

**无占位符：**
- [x] 所有代码步骤包含完整代码
- [x] 所有命令包含预期输出
- [x] 类型和字段名一致

**类型一致性：**
- `skillDescription` 在 schema 中为可选字段 `String?`
- 在 state 中为可选 `skillDescription?: string`
- API 中 skillDescription 为必填输入
- 节点中处理可能为 null 的情况
