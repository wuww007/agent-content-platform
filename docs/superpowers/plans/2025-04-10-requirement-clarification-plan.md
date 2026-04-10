# Requirement Clarification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a requirement clarification stage before research that asks clarifying questions based on skill description and presents tutorial schemes for user selection.

**Architecture:** Insert a new `requirementClarificationNode` between `topicGeneratorNode` and `researchNode`. The node uses LangGraph's `interruptBefore` mechanism to pause for user input twice: first for answering clarification questions, then for selecting a scheme. Selected scheme's search keywords are passed to `researchNode`.

**Tech Stack:** TypeScript, LangGraph, Prisma, Next.js API Routes, React

---

## File Structure

| File | Purpose |
|------|---------|
| `packages/shared/prisma/schema.prisma` | Add `REQUIREMENT_CLARIFICATION` to `ReviewStage`, add clarification fields to `TutorialGeneration` |
| `packages/shared/src/agents/state.ts` | Add `clarificationQuestions`, `clarificationAnswers`, `proposedSchemes`, `selectedScheme` to state |
| `packages/shared/src/agents/nodes/clarification.ts` | **NEW** - `requirementClarificationNode` implementation |
| `packages/shared/src/agents/prompts/clarification.ts` | **NEW** - Prompts for generating questions and schemes |
| `packages/shared/src/agents/nodes/human-review.ts` | Modify to handle `REQUIREMENT_CLARIFICATION` stage routing |
| `packages/shared/src/agents/nodes/research.ts` | Modify to use `selectedScheme.searchKeywords` if available |
| `packages/shared/src/agents/graph.ts` | Insert `requirementClarificationNode` and update routing |
| `packages/shared/src/agents/nodes/index.ts` | Export new clarification node |
| `apps/web/app/api/generations/[id]/clarification/route.ts` | **NEW** - API for getting/submitting clarification answers |
| `apps/web/app/api/generations/[id]/clarification/select/route.ts` | **NEW** - API for selecting a scheme |
| `apps/web/app/api/generations/[id]/clarification/regenerate/route.ts` | **NEW** - API for regenerating schemes |

---

## Task 1: Database Schema Updates

**Files:**
- Modify: `packages/shared/prisma/schema.prisma:48-59`

- [ ] **Step 1: Add REQUIREMENT_CLARIFICATION to ReviewStage enum**

```prisma
enum ReviewStage {
  REQUIREMENT_CLARIFICATION  // Add this first
  RESEARCH_REVIEW
  OUTLINE_REVIEW
  CHAPTER_REVIEW
  EXERCISE_REVIEW
}
```

- [ ] **Step 2: Add clarification fields to TutorialGeneration model**

Add after line 275 (after `reviewFeedback`):

```prisma
  // 需求澄清阶段数据
  clarificationQuestions  Json?    // AI生成的澄清问题 [{id, text, type, options}]
  clarificationAnswers    Json?    // 用户回答 {questionId: answer}
  proposedSchemes         Json?    // 生成的教程方案数组
  selectedScheme          Json?    // 用户选择的方案
  clarificationAttempts   Int      @default(0)  // 方案重新生成次数
```

- [ ] **Step 3: Run migration**

```bash
cd packages/shared && npx prisma migrate dev --name add_clarification_fields
```

Expected: Migration created successfully

- [ ] **Step 4: Generate Prisma client**

```bash
cd packages/shared && npx prisma generate
```

Expected: Client generated successfully

- [ ] **Step 5: Commit**

```bash
git add packages/shared/prisma/
git commit -m "feat(db): add requirement clarification fields to schema"
```

---

## Task 2: Update State Interface

**Files:**
- Modify: `packages/shared/src/agents/state.ts:15-51`

- [ ] **Step 1: Add TutorialScheme interface**

Add after line 14:

```typescript
export interface TutorialScheme {
  id: string;
  title: string;
  description: string;
  targetAudience: string;
  learningObjectives: string[];
  estimatedDuration: string;
  prerequisites: string[];
  searchKeywords: string[];
}

export interface ClarificationQuestion {
  id: string;
  text: string;
  type: 'single_choice' | 'multiple_choice' | 'text';
  options?: { value: string; label: string }[];
}
```

- [ ] **Step 2: Add clarification fields to TutorialGenState**

Add after line 21 (`skillDescription?: string`):

```typescript
  // 需求澄清阶段
  clarificationQuestions?: ClarificationQuestion[];
  clarificationAnswers?: Record<string, string>;
  proposedSchemes?: TutorialScheme[];
  selectedScheme?: TutorialScheme;
  clarificationAttempts?: number;
```

- [ ] **Step 3: Update StateSchema**

Add after line 60 (`skillDescription`):

```typescript
  clarificationQuestions: { value: null },
  clarificationAnswers: { value: null },
  proposedSchemes: { value: null },
  selectedScheme: { value: null },
  clarificationAttempts: { value: 0 },
```

- [ ] **Step 4: Commit**

```bash
git add packages/shared/src/agents/state.ts
git commit -m "feat(agents): add clarification fields to state"
```

---

## Task 3: Create Clarification Prompts

**Files:**
- Create: `packages/shared/src/agents/prompts/clarification.ts`

- [ ] **Step 1: Create prompts file**

```typescript
export function generateClarificationQuestionsPrompt(
  skillDescription: string,
  targetAudience: string
): string {
  return `基于以下技能描述和目标受众，生成 3-5 个澄清问题，帮助明确教程的具体方向。

技能描述：
${skillDescription}

目标受众：${targetAudience}

要求：
1. 问题应该涵盖：难度级别、应用场景、重点方向、时间投入、先决条件
2. 问题类型包括单选、多选和文本输入
3. 单选/多选问题必须提供选项
4. 问题要简洁明了，易于理解

输出格式：JSON数组
[
  {
    "id": "q1",
    "text": "问题文本",
    "type": "single_choice",
    "options": [
      { "value": "beginner", "label": "入门" },
      { "value": "intermediate", "label": "进阶" },
      { "value": "advanced", "label": "高级" }
    ]
  },
  {
    "id": "q2",
    "text": "另一个问题",
    "type": "text"
  }
]`;
}

export function generateSchemesPrompt(
  skillDescription: string,
  targetAudience: string,
  answers: Record<string, string>
): string {
  return `基于以下信息，生成 2-3 个不同的教程方案供用户选择。

技能描述：
${skillDescription}

目标受众：${targetAudience}

用户回答：
${JSON.stringify(answers, null, 2)}

要求：
1. 每个方案应有不同的侧重点或难度
2. 方案要具体、可执行
3. 包含用于搜索素材的关键词

输出格式：JSON数组
[
  {
    "id": "scheme-1",
    "title": "方案标题（简洁吸引人）",
    "description": "方案描述（100字以内）",
    "targetAudience": "具体目标受众",
    "learningObjectives": ["目标1", "目标2", "目标3"],
    "estimatedDuration": "预估时长（如：8小时）",
    "prerequisites": ["先决条件1", "先决条件2"],
    "searchKeywords": ["关键词1", "关键词2", "关键词3"]
  }
]`;
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/shared/src/agents/prompts/clarification.ts
git commit -m "feat(agents): add clarification prompts"
```

---

## Task 4: Create Requirement Clarification Node

**Files:**
- Create: `packages/shared/src/agents/nodes/clarification.ts`

- [ ] **Step 1: Create clarification node file**

```typescript
import { createAnthropicClient } from '../../core/anthropic-client.js';
import { TutorialGenState, ClarificationQuestion, TutorialScheme } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, ReviewStage, GenerationStatus } from '@prisma/client';
import {
  generateClarificationQuestionsPrompt,
  generateSchemesPrompt,
} from '../prompts/clarification.js';

const model = createAnthropicClient({ temperature: 0.3 });

let prisma: PrismaClient | undefined;

export function setClarificationPrisma(client: PrismaClient) {
  prisma = client;
}

/**
 * 需求澄清节点
 * 根据 skillDescription 生成澄清问题，或基于回答生成方案
 */
export async function requirementClarificationNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Starting requirement clarification node');

  if (!prisma) {
    throw new Error('Prisma client not set. Call setClarificationPrisma() before running.');
  }

  try {
    // 获取 generation 数据
    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id: state.generationId },
      select: { skillDescription: true, targetAudience: true },
    });

    if (!generation?.skillDescription) {
      // 如果没有 skillDescription，跳过澄清阶段
      logger.info({ generationId: state.generationId }, 'No skillDescription, skipping clarification');
      return {};
    }

    // 步骤 1: 如果没有问题，生成问题
    if (!state.clarificationQuestions || state.clarificationQuestions.length === 0) {
      return await generateQuestions(state, generation.skillDescription, generation.targetAudience);
    }

    // 步骤 2: 如果有问题但无回答，等待用户回答（会在 humanReview 节点中断）
    if (!state.clarificationAnswers || Object.keys(state.clarificationAnswers).length === 0) {
      logger.info({ generationId: state.generationId }, 'Waiting for clarification answers');
      return {
        clarificationQuestions: state.clarificationQuestions,
      };
    }

    // 步骤 3: 如果有回答但没有方案，生成方案
    if (!state.proposedSchemes || state.proposedSchemes.length === 0) {
      return await generateSchemes(
        state,
        generation.skillDescription,
        generation.targetAudience,
        state.clarificationAnswers
      );
    }

    // 步骤 4: 如果有方案但无选择，等待用户选择（会在 humanReview 节点中断）
    if (!state.selectedScheme) {
      logger.info({ generationId: state.generationId }, 'Waiting for scheme selection');
      return {
        proposedSchemes: state.proposedSchemes,
      };
    }

    // 步骤 5: 已有选择，直接进入 research
    logger.info(
      { generationId: state.generationId, schemeId: state.selectedScheme.id },
      'Scheme selected, proceeding to research'
    );
    return {
      selectedScheme: state.selectedScheme,
    };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Requirement clarification failed');
    throw error;
  }
}

/**
 * 生成澄清问题
 */
async function generateQuestions(
  state: TutorialGenState,
  skillDescription: string,
  targetAudience: string
): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Generating clarification questions');

  const prompt = generateClarificationQuestionsPrompt(skillDescription, targetAudience);
  const response = await model.invoke(prompt);
  const content = response.content as string;

  let questions: ClarificationQuestion[] = [];
  try {
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      questions = JSON.parse(jsonMatch[0]);
    }
  } catch (e) {
    logger.warn({ err: e, content }, 'Failed to parse questions, using defaults');
    questions = getDefaultQuestions();
  }

  // 创建审核记录
  const review = await prisma!.generationReview.create({
    data: {
      generationId: state.generationId,
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      reviewData: {
        type: 'questions',
        questions,
        skillDescription,
        targetAudience,
      },
    },
  });

  // 更新 generation 状态
  await prisma!.tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      currentReviewId: review.id,
      clarificationQuestions: questions,
    },
  });

  logger.info(
    { generationId: state.generationId, questionCount: questions.length, reviewId: review.id },
    'Clarification questions generated'
  );

  return {
    clarificationQuestions: questions,
    status: GenerationStatus.PENDING_REVIEW,
    currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
    pendingReviewId: review.id,
  };
}

/**
 * 生成教程方案
 */
async function generateSchemes(
  state: TutorialGenState,
  skillDescription: string,
  targetAudience: string,
  answers: Record<string, string>
): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Generating tutorial schemes');

  // 检查重新生成次数
  const generation = await prisma!.tutorialGeneration.findUnique({
    where: { id: state.generationId },
    select: { clarificationAttempts: true },
  });

  const attempts = generation?.clarificationAttempts || 0;
  if (attempts >= 3) {
    logger.warn({ generationId: state.generationId, attempts }, 'Max regeneration attempts reached');
  }

  const prompt = generateSchemesPrompt(skillDescription, targetAudience, answers);
  const response = await model.invoke(prompt);
  const content = response.content as string;

  let schemes: TutorialScheme[] = [];
  try {
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      schemes = JSON.parse(jsonMatch[0]);
    }
  } catch (e) {
    logger.warn({ err: e, content }, 'Failed to parse schemes, using fallback');
    schemes = [getFallbackScheme(skillDescription, targetAudience)];
  }

  // 确保每个 scheme 有 id
  schemes = schemes.map((s, i) => ({
    ...s,
    id: s.id || `scheme-${i + 1}`,
  }));

  // 创建新的审核记录（方案选择）
  const review = await prisma!.generationReview.create({
    data: {
      generationId: state.generationId,
      stage: ReviewStage.REQUIREMENT_CLARIFICATION,
      reviewData: {
        type: 'schemes',
        schemes,
        answers,
      },
    },
  });

  // 更新 generation
  await prisma!.tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
      currentReviewId: review.id,
      proposedSchemes: schemes,
      clarificationAttempts: attempts + 1,
    },
  });

  logger.info(
    { generationId: state.generationId, schemeCount: schemes.length, reviewId: review.id },
    'Tutorial schemes generated'
  );

  return {
    proposedSchemes: schemes,
    status: GenerationStatus.PENDING_REVIEW,
    currentReviewStage: ReviewStage.REQUIREMENT_CLARIFICATION,
    pendingReviewId: review.id,
  };
}

/**
 * 默认问题列表（AI 生成失败时使用）
 */
function getDefaultQuestions(): ClarificationQuestion[] {
  return [
    {
      id: 'difficulty',
      text: '您希望教程的难度级别是？',
      type: 'single_choice',
      options: [
        { value: 'beginner', label: '入门（基础概念）' },
        { value: 'intermediate', label: '进阶（实战技巧）' },
        { value: 'advanced', label: '高级（深入原理）' },
      ],
    },
    {
      id: 'application',
      text: '主要应用场景是什么？',
      type: 'text',
    },
    {
      id: 'duration',
      text: '预期学习时长？',
      type: 'single_choice',
      options: [
        { value: 'short', label: '短时间（2-4小时）' },
        { value: 'medium', label: '中等（6-10小时）' },
        { value: 'long', label: '深度（12+小时）' },
      ],
    },
  ];
}

/**
 * 回退方案（AI 生成失败时使用）
 */
function getFallbackScheme(skillDescription: string, targetAudience: string): TutorialScheme {
  return {
    id: 'scheme-1',
    title: `${skillDescription}完整教程`,
    description: `为${targetAudience}设计的${skillDescription}系统教程`,
    targetAudience,
    learningObjectives: ['掌握核心概念', '具备实战能力'],
    estimatedDuration: '8小时',
    prerequisites: ['相关基础知识'],
    searchKeywords: [skillDescription, 'tutorial', 'guide'],
  };
}

export { prisma };

- [ ] **Step 2: Commit**

```bash
git add packages/shared/src/agents/nodes/clarification.ts
git commit -m "feat(agents): add requirement clarification node"
```

---

## Task 5: Update Human Review Node

**Files:**
- Modify: `packages/shared/src/agents/nodes/human-review.ts`

- [ ] **Step 1: Add REQUIREMENT_CLARIFICATION routing**

Add after line 54 (before `routeAfterHumanReview` function):

```typescript
// Clarification action types
export type ClarificationAction =
  | 'CLARIFICATION_ANSWERED'
  | 'SCHEME_SELECTED'
  | 'SKIP_CLARIFICATION'
  | 'REGENERATE_SCHEMES';
```

- [ ] **Step 2: Update routeAfterHumanReview function**

Replace the function (lines 55-73) with:

```typescript
export function routeAfterHumanReview(state: TutorialGenState): string {
  switch (state.currentReviewStage) {
    case ReviewStage.REQUIREMENT_CLARIFICATION:
      return 'requirementClarification';
    case ReviewStage.RESEARCH_REVIEW:
      return 'planner';
    case ReviewStage.OUTLINE_REVIEW:
      return 'writer';
    case ReviewStage.CHAPTER_REVIEW:
      return 'writer';
    case ReviewStage.EXERCISE_REVIEW:
      return END;
    default:
      if (state.status === GenerationStatus.PLANNING) {
        return 'planner';
      }
      return END;
  }
}
```

- [ ] **Step 3: Update handleApprove for REQUIREMENT_CLARIFICATION**

Add case before line 101:

```typescript
    case ReviewStage.REQUIREMENT_CLARIFICATION: {
      const review = await prisma.generationReview.findUnique({
        where: { id: state.pendingReviewId },
      });
      const action = review?.reviewData?.clarificationAction as ClarificationAction;

      if (action === 'SCHEME_SELECTED') {
        // 提取选中的方案
        const selectedScheme = review?.reviewData?.selectedScheme;
        updateData.selectedScheme = selectedScheme;
        nextStatus = GenerationStatus.RESEARCHING;
      } else {
        // 其他情况（回答完成、跳过）保持在当前阶段
        nextStatus = GenerationStatus.PENDING_REVIEW;
      }
      break;
    }
```

- [ ] **Step 4: Update handleRegenerate for REQUIREMENT_CLARIFICATION**

Add case before line 200:

```typescript
    case ReviewStage.REQUIREMENT_CLARIFICATION: {
      backToStatus = GenerationStatus.PENDING_REVIEW;
      // 清除已生成的方案，保留回答
      await prisma.tutorialGeneration.update({
        where: { id: state.generationId },
        data: {
          proposedSchemes: null,
        },
      });
      break;
    }
```

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/agents/nodes/human-review.ts
git commit -m "feat(agents): update human review node for clarification stage"
```

---

## Task 6: Update Research Node

**Files:**
- Modify: `packages/shared/src/agents/nodes/research.ts:60-92`

- [ ] **Step 1: Modify search query generation logic**

Replace lines 62-92 with:

```typescript
    // 如果有审核反馈，根据反馈调整搜索策略
    let searchQueries: SearchQuery[] = [];
    if (state.reviewFeedback) {
      logger.info({ feedback: state.reviewFeedback }, 'Adjusting search based on review feedback');
      searchQueries = generateAdjustedQueries(state.topic, state.reviewFeedback);
    } else if (state.selectedScheme?.searchKeywords?.length > 0) {
      // 使用选定方案的搜索关键词
      logger.info(
        { keywords: state.selectedScheme.searchKeywords },
        'Using selected scheme keywords for search'
      );
      searchQueries = state.selectedScheme.searchKeywords.map((keyword) => ({
        query: keyword,
        category: 'general' as const,
      }));
    } else {
      // 生成搜索查询
      const prompt = generateSearchQueriesPrompt(state.topic, state.targetAudience);
      const response = await model.invoke(prompt);
      const content = response.content as string;

      let queries: string[] = [];
      try {
        const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
        const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
        const jsonMatch = jsonContent.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          queries = JSON.parse(jsonMatch[0]);
        }
      } catch (e) {
        logger.warn({ err: e, content }, 'Failed to parse search queries, using fallback');
        queries = [
          `${state.topic} tutorial guide`,
          `${state.topic} best practices`,
          `${state.topic} examples`,
        ];
      }

      searchQueries = queries.map((q) => ({ query: q, category: 'general' }));
    }
```

- [ ] **Step 2: Commit**

```bash
git add packages/shared/src/agents/nodes/research.ts
git commit -m "feat(agents): use scheme keywords in research node"
```

---

## Task 7: Update Graph

**Files:**
- Modify: `packages/shared/src/agents/graph.ts`

- [ ] **Step 1: Import clarification node**

Add after line 9:

```typescript
import {
  requirementClarificationNode,
  setClarificationPrisma,
} from './nodes/clarification.js';
```

- [ ] **Step 2: Update state annotation**

Add after line 79 (`skillDescription`):

```typescript
  clarificationQuestions: Annotation<ClarificationQuestion[] | undefined>(),
  clarificationAnswers: Annotation<Record<string, string> | undefined>(),
  proposedSchemes: Annotation<TutorialScheme[] | undefined>(),
  selectedScheme: Annotation<TutorialScheme | undefined>(),
  clarificationAttempts: Annotation<number | undefined>(),
```

Add import at top:
```typescript
import { ClarificationQuestion, TutorialScheme } from './state.js';
```

- [ ] **Step 3: Add clarification node to workflow**

After line 109 (`setTopicGeneratorPrisma`), add:

```typescript
  setClarificationPrisma(prisma);
```

- [ ] **Step 4: Update workflow definition**

Replace lines 112-143 with:

```typescript
  const workflow = new StateGraph(TutorialState)
    .addNode('generateTopic', topicGeneratorNode)
    .addNode('requirementClarification', requirementClarificationNode)
    .addNode('research', researchNode)
    .addNode('planner', plannerNode)
    .addNode('plannerReviewer', plannerReviewerNode)
    .addNode('writer', writerNode)
    .addNode('validator', validatorNode)
    .addNode('humanReview', humanReviewNode)
    .addEdge(START, 'generateTopic')
    .addEdge('generateTopic', 'requirementClarification')
    .addEdge('requirementClarification', 'humanReview')
    .addEdge('research', 'humanReview')
    .addConditionalEdges('humanReview', routeAfterHumanReview)
    .addEdge('planner', 'plannerReviewer')
    .addConditionalEdges('plannerReviewer', shouldContinueReview, {
      approve: 'writer',
      revise: 'planner',
    })
    .addConditionalEdges('writer', shouldContinueWriting, {
      outline: 'writer',
      expanding: 'writer',
      merging: 'writer',
      write: 'writer',
      validate: 'validator',
      humanReview: 'humanReview',
    })
    .addConditionalEdges('validator', shouldContinueValidating, {
      revise: 'writer',
      finish: 'humanReview',
    });
```

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/agents/graph.ts
git commit -m "feat(agents): add requirement clarification node to graph"
```

---

## Task 8: Export Clarification Node

**Files:**
- Modify: `packages/shared/src/agents/nodes/index.ts`

- [ ] **Step 1: Add export**

Add at end of file:

```typescript
export {
  requirementClarificationNode,
  setClarificationPrisma,
} from './clarification.js';
```

- [ ] **Step 2: Commit**

```bash
git add packages/shared/src/agents/nodes/index.ts
git commit -m "feat(agents): export clarification node"
```

---

## Task 9: Create Clarification API Routes

**Files:**
- Create: `apps/web/app/api/generations/[id]/clarification/route.ts`

- [ ] **Step 1: Create clarification API file**

```typescript
import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import { Queue } from 'bullmq';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

/**
 * GET /api/generations/:id/clarification
 * 获取当前澄清状态
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      select: {
        status: true,
        currentReviewStage: true,
        clarificationQuestions: true,
        clarificationAnswers: true,
        proposedSchemes: true,
        selectedScheme: true,
        clarificationAttempts: true,
        skillDescription: true,
        targetAudience: true,
      },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    // 确定当前阶段
    let stage: 'questions' | 'schemes' | 'completed' = 'completed';
    if (!generation.clarificationQuestions) {
      stage = 'questions';
    } else if (!generation.clarificationAnswers) {
      stage = 'questions';
    } else if (!generation.proposedSchemes) {
      stage = 'schemes';
    } else if (!generation.selectedScheme) {
      stage = 'schemes';
    }

    return NextResponse.json({
      stage,
      questions: generation.clarificationQuestions,
      answers: generation.clarificationAnswers,
      schemes: generation.proposedSchemes,
      selectedScheme: generation.selectedScheme,
      skillDescription: generation.skillDescription,
      targetAudience: generation.targetAudience,
      clarificationAttempts: generation.clarificationAttempts,
    });
  } catch (error) {
    console.error('Failed to get clarification status:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/generations/:id/clarification
 * 提交澄清回答或跳过
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const { answers, skip } = body;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { reviews: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    if (generation.currentReviewStage !== ReviewStage.REQUIREMENT_CLARIFICATION) {
      return NextResponse.json(
        { error: 'Not in clarification stage', currentStage: generation.currentReviewStage },
        { status: 400 }
      );
    }

    const currentReview = generation.reviews[0];
    if (!currentReview) {
      return NextResponse.json({ error: 'No active review found' }, { status: 400 });
    }

    // 更新审核记录和 generation
    await prisma.$transaction([
      prisma.generationReview.update({
        where: { id: currentReview.id },
        data: {
          reviewData: {
            ...currentReview.reviewData,
            clarificationAction: skip ? 'SKIP_CLARIFICATION' : 'CLARIFICATION_ANSWERED',
            answers: skip ? {} : answers,
          },
        },
      }),
      prisma.tutorialGeneration.update({
        where: { id },
        data: {
          clarificationAnswers: skip ? {} : answers,
        },
      }),
    ]);

    // 触发 workflow 继续
    await generationQueue.add(
      'resume-generation',
      {
        generationId: id,
        reviewId: currentReview.id,
        action: skip ? 'SKIP_CLARIFICATION' : 'CLARIFICATION_ANSWERED',
      },
      {
        jobId: `${id}-resume-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      }
    );

    return NextResponse.json({
      success: true,
      message: skip ? 'Skipped clarification' : 'Answers submitted',
      status: GenerationStatus.PENDING_REVIEW,
    });
  } catch (error) {
    console.error('Failed to submit clarification:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/api/generations/\[id\]/clarification/route.ts
git commit -m "feat(api): add clarification API routes"
```

---

## Task 10: Create Scheme Selection API

**Files:**
- Create: `apps/web/app/api/generations/[id]/clarification/select/route.ts`

- [ ] **Step 1: Create scheme selection API**

```typescript
import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import { Queue } from 'bullmq';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

/**
 * POST /api/generations/:id/clarification/select
 * 选择教程方案
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { schemeId } = await request.json();

    if (!schemeId) {
      return NextResponse.json({ error: 'schemeId is required' }, { status: 400 });
    }

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { reviews: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    if (generation.currentReviewStage !== ReviewStage.REQUIREMENT_CLARIFICATION) {
      return NextResponse.json(
        { error: 'Not in clarification stage' },
        { status: 400 }
      );
    }

    // 查找选中的方案
    const schemes = generation.proposedSchemes as any[];
    const selectedScheme = schemes?.find((s) => s.id === schemeId);

    if (!selectedScheme) {
      return NextResponse.json(
        { error: 'Scheme not found', availableSchemes: schemes?.map((s) => s.id) },
        { status: 404 }
      );
    }

    const currentReview = generation.reviews[0];
    if (!currentReview) {
      return NextResponse.json({ error: 'No active review found' }, { status: 400 });
    }

    // 更新审核记录和 generation
    await prisma.$transaction([
      prisma.generationReview.update({
        where: { id: currentReview.id },
        data: {
          action: 'APPROVE',
          reviewData: {
            ...currentReview.reviewData,
            clarificationAction: 'SCHEME_SELECTED',
            selectedScheme,
          },
        },
      }),
      prisma.tutorialGeneration.update({
        where: { id },
        data: {
          selectedScheme,
        },
      }),
    ]);

    // 触发 workflow 继续
    await generationQueue.add(
      'resume-generation',
      {
        generationId: id,
        reviewId: currentReview.id,
        action: 'APPROVE',
      },
      {
        jobId: `${id}-resume-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      }
    );

    return NextResponse.json({
      success: true,
      message: 'Scheme selected, starting research',
      status: GenerationStatus.RESEARCHING,
      scheme: selectedScheme,
    });
  } catch (error) {
    console.error('Failed to select scheme:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/api/generations/\[id\]/clarification/select/route.ts
git commit -m "feat(api): add scheme selection API"
```

---

## Task 11: Create Scheme Regeneration API

**Files:**
- Create: `apps/web/app/api/generations/[id]/clarification/regenerate/route.ts`

- [ ] **Step 1: Create regeneration API**

```typescript
import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { ReviewStage } from '@prisma/client';
import { Queue } from 'bullmq';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

const MAX_REGENERATIONS = 3;

/**
 * POST /api/generations/:id/clarification/regenerate
 * 重新生成教程方案
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { reviews: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    if (!generation) {
      return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
    }

    if (generation.currentReviewStage !== ReviewStage.REQUIREMENT_CLARIFICATION) {
      return NextResponse.json(
        { error: 'Not in clarification stage' },
        { status: 400 }
      );
    }

    // 检查重新生成次数
    const currentAttempts = generation.clarificationAttempts || 0;
    if (currentAttempts >= MAX_REGENERATIONS) {
      return NextResponse.json(
        {
          error: 'Max regeneration attempts reached',
          maxAttempts: MAX_REGENERATIONS,
        },
        { status: 400 }
      );
    }

    const currentReview = generation.reviews[0];
    if (!currentReview) {
      return NextResponse.json({ error: 'No active review found' }, { status: 400 });
    }

    // 清除已生成的方案
    await prisma.tutorialGeneration.update({
      where: { id },
      data: {
        proposedSchemes: null,
      },
    });

    // 更新审核记录为 REGENERATE
    await prisma.generationReview.update({
      where: { id: currentReview.id },
      data: {
        action: 'REGENERATE',
        reviewData: {
          ...currentReview.reviewData,
          clarificationAction: 'REGENERATE_SCHEMES',
        },
      },
    });

    // 触发 workflow 继续
    await generationQueue.add(
      'resume-generation',
      {
        generationId: id,
        reviewId: currentReview.id,
        action: 'REGENERATE',
      },
      {
        jobId: `${id}-resume-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      }
    );

    return NextResponse.json({
      success: true,
      message: 'Regenerating schemes',
      remainingAttempts: MAX_REGENERATIONS - currentAttempts - 1,
    });
  } catch (error) {
    console.error('Failed to regenerate schemes:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/app/api/generations/\[id\]/clarification/regenerate/route.ts
git commit -m "feat(api): add scheme regeneration API"
```


---

## Task 12: Build and Test

**Files:**
- All modified files

- [ ] **Step 1: Build shared package**

```bash
cd packages/shared && npm run build
```

Expected: Build succeeds with no TypeScript errors

- [ ] **Step 2: Build web app**

```bash
cd apps/web && npm run build
```

Expected: Build succeeds

- [ ] **Step 3: Run type check**

```bash
npm run typecheck
```

Expected: No type errors

- [ ] **Step 4: Commit**

```bash
git commit -m "build: verify requirement clarification feature builds correctly"
```

---

## Spec Coverage Check

| Spec Requirement | Implementation Task |
|------------------|---------------------|
| Add REQUIREMENT_CLARIFICATION to ReviewStage | Task 1, Step 1 |
| Add clarification fields to state | Task 2 |
| Create prompts for questions and schemes | Task 3 |
| Create requirementClarificationNode | Task 4 |
| Handle CLARIFICATION_ANSWERED action | Task 5, Task 9 |
| Handle SCHEME_SELECTED action | Task 5, Task 10 |
| Handle SKIP_CLARIFICATION action | Task 5, Task 9 |
| Handle REGENERATE_SCHEMES action | Task 5, Task 11 |
| Update research node to use scheme keywords | Task 6 |
| Insert node into graph workflow | Task 7 |
| Create GET /api/generations/:id/clarification | Task 9 |
| Create POST /api/generations/:id/clarification | Task 9 |
| Create POST /api/generations/:id/clarification/select | Task 10 |
| Create POST /api/generations/:id/clarification/regenerate | Task 11 |

---

## Plan Complete

**Plan saved to:** `docs/superpowers/plans/2025-04-10-requirement-clarification-plan.md`

**Two execution options:**

1. **Subagent-Driven (recommended)** - Dispatch a fresh subagent per task, review between tasks, fast iteration
2. **Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

**Which approach would you prefer?**
