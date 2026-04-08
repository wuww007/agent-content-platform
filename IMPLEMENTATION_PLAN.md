# 教程生成系统增强 - 执行方案

## 背景
当前系统在生成教程时存在两个问题：
1. **Research阶段**：搜索结果可信程度不一，没有优先使用官方文档
2. **Writing阶段**：编写章节内容时没有针对性参考资料，仅用通用的搜索结果前几条

## 目标
1. 建立来源可信度评估体系，优先使用官方/权威来源
2. 实现上下文控制，防止Prompt超出模型限制
3. 在编写章节时提供与当前小节主题相关的参考资料

---

## 阶段一：Research & Planner 增强

### 1.1 数据库Schema更新

修改 `SearchResult` 模型，添加可信度字段：

```prisma
enum SourceType {
  OFFICIAL    // 官方文档 (react.dev, docs.python.org)
  GITHUB      // GitHub 仓库
  EDUCATIONAL // 知名教育平台 (MDN, W3Schools)
  COMMUNITY   // 社区博客 (Dev.to, Medium)
  FORUM       // 论坛 (StackOverflow, Reddit)
  UNKNOWN
}

model SearchResult {
  id            String      @id @default(cuid())
  generationId  String
  title         String
  url           String
  snippet       String
  content       String?     // 可选：完整内容或摘要
  relevanceScore Float?     // 相关性评分
  
  // 新增字段
  sourceType    SourceType  @default(UNKNOWN)
  domainScore   Int         @default(0)  // 0-100
  isOfficial    Boolean     @default(false)
  
  createdAt     DateTime    @default(now())
  generation    TutorialGeneration @relation(fields: [generationId], references: [id], onDelete: Cascade)

  @@index([generationId])
}
```

### 1.2 官方来源配置

创建 `packages/shared/src/config/official-sources.ts`：

```typescript
export interface SourcePattern {
  pattern: RegExp;
  name: string;
  type: 'official' | 'educational' | 'community';
  score: number;
}

export const OFFICIAL_SOURCE_PATTERNS: SourcePattern[] = [
  // 前端框架
  { pattern: /react\.dev/, name: 'React', type: 'official', score: 100 },
  { pattern: /vuejs\.org/, name: 'Vue', type: 'official', score: 100 },
  { pattern: /angular\.io/, name: 'Angular', type: 'official', score: 100 },
  { pattern: /svelte\.dev\/docs/, name: 'Svelte', type: 'official', score: 100 },
  { pattern: /nextjs\.org\/docs/, name: 'Next.js', type: 'official', score: 100 },
  
  // 后端/运行时
  { pattern: /nodejs\.org\/docs/, name: 'Node.js', type: 'official', score: 100 },
  { pattern: /docs\.python\.org/, name: 'Python', type: 'official', score: 100 },
  { pattern: /golang\.org\/doc/, name: 'Go', type: 'official', score: 100 },
  { pattern: /docs\.rust-lang\.org/, name: 'Rust', type: 'official', score: 100 },
  
  // 数据库
  { pattern: /postgresql\.org\/docs/, name: 'PostgreSQL', type: 'official', score: 100 },
  { pattern: /docs\.mongodb\.com/, name: 'MongoDB', type: 'official', score: 100 },
  { pattern: /redis\.io\/docs/, name: 'Redis', type: 'official', score: 100 },
  
  // 云服务
  { pattern: /docs\.aws\.amazon\.com/, name: 'AWS', type: 'official', score: 100 },
  { pattern: /learn\.microsoft\.com\/azure/, name: 'Azure', type: 'official', score: 100 },
  { pattern: /cloud\.google\.com\/docs/, name: 'GCP', type: 'official', score: 100 },
  
  // 权威教育平台
  { pattern: /developer\.mozilla\.org/, name: 'MDN', type: 'educational', score: 90 },
  { pattern: /web\.dev/, name: 'Web.dev', type: 'educational', score: 90 },
  { pattern: /w3schools\.com/, name: 'W3Schools', type: 'educational', score: 75 },
  
  // GitHub
  { pattern: /github\.com/, name: 'GitHub', type: 'community', score: 80 },
  
  // 通用官方文档匹配
  { pattern: /^https:\/\/(docs|documentation)\.[a-z0-9-]+\./, name: 'Generic Docs', type: 'official', score: 90 },
];

export function assessSourceCredibility(url: string, title: string): {
  sourceType: SourceType;
  domainScore: number;
  isOfficial: boolean;
} {
  // 实现匹配逻辑
}
```

### 1.3 Research节点增强

修改 `packages/shared/src/agents/nodes/research.ts`：

```typescript
// 新增配置
export const RESEARCH_CONFIG = {
  maxQueries: 5,
  resultsPerQuery: 5,
  maxResultsToStore: 25,
  maxResultsForPlanner: 15,
  quota: {
    minOfficial: 3,
    minEducational: 2,
    maxPerDomain: 2,
  },
  maxPromptChars: 80000,
};

// 分层过滤函数
function selectDiverseResults(
  results: ScoredSearchResult[],
  config: typeof RESEARCH_CONFIG.quota & { maxTotal: number }
): ScoredSearchResult[] {
  // 1. 优先选官方来源
  // 2. 补充教育来源
  // 3. 控制同域名数量
  // 4. 确保多样性
}

// 相关性计算
function calculateRelevance(
  results: SearchResult[],
  topic: string
): ScoredSearchResult[] {
  // 使用关键词匹配计算相关性分数
}
```

### 1.4 Planner Prompt优化

修改 `packages/shared/src/agents/prompts/planner.ts`：

```typescript
export function createOutlinePrompt(
  topic: string, 
  searchResults: SearchResultInput[]
): string {
  // 按可信度排序
  const sorted = [...searchResults].sort((a, b) => {
    if (a.isOfficial && !b.isOfficial) return -1;
    if (!a.isOfficial && b.isOfficial) return 1;
    return b.domainScore - a.domainScore;
  });

  // 添加可信度标记
  const sourcesText = sorted.map((r, i) => {
    const badge = r.isOfficial ? '🏆 [官方]' : 
                  r.sourceType === 'EDUCATIONAL' ? '📚 [权威]' : '';
    return `${i + 1}. ${badge} ${r.title}\n   ${r.snippet}\n   来源: ${r.url}`;
  }).join('\n\n');

  return `...
IMPORTANT: The research sources below are RANKED BY CREDIBILITY. 
Official documentation sources (🏆) are the MOST TRUSTWORTHY and should be prioritized.

${sourcesText}

When creating the outline:
1. Prioritize concepts and best practices from OFFICIAL sources
2. Be cautious about information from community blogs unless confirmed by official docs
3. Ensure technical accuracy aligns with official documentation
...`;
}
```

---

## 阶段二：Writer 增强

### 2.1 针对性参考资料检索

修改 `packages/shared/src/agents/nodes/writer.ts`，添加：

```typescript
interface RelevantSource extends SearchResultInput {
  relevanceScore: number;
  compositeScore: number;
}

function getRelevantSourcesForSection(
  section: { title: string; keyPoints: string[] },
  allResults: SearchResultInput[],
  maxResults: number = 5
): RelevantSource[] {
  // 1. 计算每条结果与 section 的关键词匹配分数
  // 2. 结合可信度计算综合分数 (relevance × credibility)
  // 3. 返回排序后的 top N
}

// 必要时做补充搜索
async function getSectionSources(
  section: { title: string; keyPoints: string[] },
  topic: string,
  allResults: SearchResultInput[]
): Promise<SearchResultInput[]> {
  // 1. 先从已有结果中筛选
  // 2. 如果平均相关性低于阈值，做针对性搜索
  // 3. 合并结果重新评分
}
```

### 2.2 Writer Prompt优化

修改 `packages/shared/src/agents/prompts/writer.ts`：

```typescript
export function expandSectionPrompt(
  section: SectionInput,
  contextSections: ContextSectionInput[],
  searchResults: SearchResultInput[]
): string {
  // 按可信度标记
  const sourcesText = searchResults
    .map((r) => {
      const badge = r.isOfficial ? '🏆 官方' : 
                    r.sourceType === 'EDUCATIONAL' ? '📚 权威' : 
                    r.relevanceScore && r.relevanceScore > 3 ? '✓ 高度相关' : '';
      return `- ${badge} ${r.title}\n  ${r.snippet.slice(0, 150)}\n  参考: ${r.url}`;
    })
    .join('\n\n');

  return `...
## 参考资料（已按相关性和可信度排序）

${sourcesText || '无'}

### 写作指引
1. **优先参考带 🏆 标记的官方文档**，确保技术准确性
2. **高相关性资料（✓）**提供了当前小节的具体实现细节
3. 如果参考资料与你要表达的内容冲突，**以官方文档为准**
4. 涉及代码示例时，**务必验证语法正确性**
...`;
}
```

---

## 实施顺序

1. **数据库迁移** - 添加字段后需要运行 `prisma migrate`
2. **配置层** - 创建 official-sources.ts
3. **Research节点** - 实现分层过滤
4. **Planner Prompt** - 更新提示词
5. **Writer节点** - 实现针对性检索
6. **Writer Prompt** - 更新提示词
7. **测试验证** - 端到端测试

---

## 预期效果

- **质量提升**：大纲和内容优先基于官方文档生成，技术准确性更高
- **可控成本**：通过分层过滤控制Token使用量，不会超出上下文限制
- **相关性强**：每个小节都有针对性的参考资料

---

## 阶段三：每步人工审核机制

在每个AI生成阶段后增加人工审核节点，审核通过才能进入下一步。

### 3.1 数据库Schema更新

#### 3.1.1 审核记录表

```prisma
enum ReviewStage {
  RESEARCH_REVIEW      // Research结果审核
  OUTLINE_REVIEW       // 大纲审核
  CHAPTER_REVIEW       // 章节内容审核
  EXERCISE_REVIEW      // 练习题审核
}

enum ReviewAction {
  APPROVE      // 通过，进入下一步
  REJECT       // 拒绝，终止流程
  REGENERATE   // 重新生成（带修改意见）
}

model GenerationReview {
  id                String      @id @default(cuid())
  generationId      String
  stage             ReviewStage // 审核阶段
  
  // 审核内容快照
  reviewData        Json?       // 当前阶段的数据快照（如搜索结果、大纲、章节内容等）
  
  // 审核结果
  action            ReviewAction?
  comment           String?     // 审核意见
  reviewedBy        String?     // 审核人
  reviewedAt        DateTime?
  
  // 修改后重新生成的关联
  parentReviewId    String?     // 上级审核（如果是重新生成）
  parentReview      GenerationReview? @relation("Regeneration", fields: [parentReviewId], references: [id])
  childReviews      GenerationReview[] @relation("Regeneration")
  
  createdAt         DateTime    @default(now())
  
  generation        TutorialGeneration @relation(fields: [generationId], references: [id], onDelete: Cascade)
  
  @@index([generationId, stage])
  @@index([generationId, createdAt])
}

// 更新 TutorialGeneration 表
model TutorialGeneration {
  // ... 原有字段 ...
  
  // 当前审核状态
  currentReviewStage    ReviewStage?   // 当前处于哪个审核阶段
  currentReviewId       String?        // 当前待审核记录ID
  
  // 审核历史
  reviews               GenerationReview[]
  
  // 各阶段通过标记（用于幂等性检查）
  researchApproved      Boolean        @default(false)
  outlineApproved       Boolean        @default(false)
  chaptersApproved      Boolean        @default(false)  // 所有章节都完成
  exercisesApproved     Boolean        @default(false)
}
```

### 3.2 审核状态流转

```
创建任务
    ↓
RESEARCHING (AI执行Research)
    ↓
RESEARCH_REVIEW (人工审核搜索结果)
    ├─ 通过 → PLANNING
    ├─ 拒绝 → 终止
    └─ 重新生成 → RESEARCHING (带修改意见)
    ↓
PLANNING (AI生成大纲)
    ↓
OUTLINE_REVIEW (人工审核大纲)
    ├─ 通过 → WRITING
    ├─ 拒绝 → 终止
    └─ 重新生成 → PLANNING (带修改意见)
    ↓
WRITING (AI逐章生成内容)
    ↓
CHAPTER_REVIEW (人工逐章审核)
    ├─ 通过 → 下一章 / EXERCISE_GENERATING
    ├─ 拒绝 → 终止
    └─ 重新生成 → 重新生成当前章节
    ↓
GENERATING_EXERCISES (AI生成练习题)
    ↓
EXERCISE_REVIEW (人工审核练习题)
    ├─ 通过 → APPROVED (完成)
    ├─ 拒绝 → 终止
    └─ 重新生成 → GENERATING_EXERCISES
```

### 3.3 审核节点实现

创建 `packages/shared/src/agents/nodes/human-review.ts`：

```typescript
import { PrismaClient, ReviewStage, ReviewAction, GenerationStatus } from '@prisma/client';
import { TutorialGenState } from '../state.js';

interface HumanReviewState extends TutorialGenState {
  currentReviewStage: ReviewStage;
  pendingReviewId: string;
}

/**
 * 人工审核检查节点
 * 检查当前是否有待审核项，根据审核结果决定下一步
 */
export async function humanReviewNode(
  state: HumanReviewState
): Promise<Partial<HumanReviewState>> {
  const prisma = getPrisma();
  
  // 1. 检查当前审核记录的状态
  const review = await prisma.generationReview.findUnique({
    where: { id: state.pendingReviewId },
  });
  
  if (!review) {
    throw new Error(`Review record not found: ${state.pendingReviewId}`);
  }
  
  // 2. 如果还未审核，保持等待状态
  if (!review.action) {
    logger.info({ reviewId: review.id, stage: review.stage }, 'Waiting for human review');
    return {
      status: GenerationStatus.PENDING_REVIEW,
      // 保持当前状态，等待人工审核
    };
  }
  
  // 3. 根据审核结果处理
  switch (review.action) {
    case ReviewAction.APPROVE:
      return handleApprove(state, review.stage);
      
    case ReviewAction.REJECT:
      return handleReject(state, review.stage);
      
    case ReviewAction.REGENERATE:
      return handleRegenerate(state, review);
      
    default:
      throw new Error(`Unknown review action: ${review.action}`);
  }
}

/**
 * 审核通过，进入下一阶段
 */
async function handleApprove(
  state: HumanReviewState, 
  stage: ReviewStage
): Promise<Partial<HumanReviewState>> {
  const prisma = getPrisma();
  
  // 更新任务状态标记
  const updateData: any = {};
  let nextStatus: GenerationStatus;
  
  switch (stage) {
    case ReviewStage.RESEARCH_REVIEW:
      updateData.researchApproved = true;
      nextStatus = GenerationStatus.PLANNING;
      break;
      
    case ReviewStage.OUTLINE_REVIEW:
      updateData.outlineApproved = true;
      nextStatus = GenerationStatus.WRITING;
      break;
      
    case ReviewStage.CHAPTER_REVIEW:
      // 检查是否还有下一章
      const hasMoreChapters = await checkHasMoreChapters(state);
      if (hasMoreChapters) {
        updateData.currentChapterIndex = state.currentChapterIndex + 1;
        nextStatus = GenerationStatus.WRITING; // 继续写下一章
      } else {
        updateData.chaptersApproved = true;
        nextStatus = GenerationStatus.GENERATING_EXERCISES;
      }
      break;
      
    case ReviewStage.EXERCISE_REVIEW:
      updateData.exercisesApproved = true;
      nextStatus = GenerationStatus.APPROVED;
      break;
      
    default:
      throw new Error(`Unknown review stage: ${stage}`);
  }
  
  await prisma.tutorialGeneration.update({
    where: { id: state.generationId },
    data: updateData,
  });
  
  return {
    status: nextStatus,
    currentReviewStage: undefined,
    pendingReviewId: undefined,
  };
}

/**
 * 审核拒绝，终止流程
 */
async function handleReject(
  state: HumanReviewState,
  stage: ReviewStage
): Promise<Partial<HumanReviewState>> {
  // 流程终止
  return {
    status: GenerationStatus.REJECTED,
    finalStatus: GenerationStatus.REJECTED,
  };
}

/**
 * 需要重新生成，回到对应阶段
 */
async function handleRegenerate(
  state: HumanReviewState,
  review: GenerationReview
): Promise<Partial<HumanReviewState>> {
  // 根据审核阶段决定回到哪个状态
  let backToStatus: GenerationStatus;
  
  switch (review.stage) {
    case ReviewStage.RESEARCH_REVIEW:
      backToStatus = GenerationStatus.RESEARCHING;
      break;
    case ReviewStage.OUTLINE_REVIEW:
      backToStatus = GenerationStatus.PLANNING;
      break;
    case ReviewStage.CHAPTER_REVIEW:
      backToStatus = GenerationStatus.WRITING;
      break;
    case ReviewStage.EXERCISE_REVIEW:
      backToStatus = GenerationStatus.GENERATING_EXERCISES;
      break;
  }
  
  // 将审核意见传递给AI（通过feedback字段）
  return {
    status: backToStatus,
    reviewFeedback: review.comment,  // 新增state字段
    currentReviewStage: undefined,
    pendingReviewId: undefined,
  };
}
```

### 3.4 AI节点触发审核

修改各AI节点，完成后自动创建审核记录：

```typescript
// 以 Research 节点为例
export async function researchNode(state: TutorialGenState) {
  // ... 原有research逻辑 ...
  
  // 检查是否需要重新生成（来自人工审核反馈）
  if (state.reviewFeedback) {
    // 根据反馈调整搜索策略
    searchQueries = adjustQueriesBasedOnFeedback(searchQueries, state.reviewFeedback);
  }
  
  // ... 执行搜索 ...
  
  // 完成后创建审核记录，进入人工审核
  const review = await prisma.generationReview.create({
    data: {
      generationId: state.generationId,
      stage: ReviewStage.RESEARCH_REVIEW,
      reviewData: {
        searchResults: results.map(r => ({
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          isOfficial: r.isOfficial,
          domainScore: r.domainScore,
        })),
      },
    },
  });
  
  await prisma.tutorialGeneration.update({
    where: { id: state.generationId },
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
}
```

### 3.5 管理后台审核页面

创建审核专用页面 `/admin/reviews`：

```typescript
// app/admin/reviews/page.tsx
export default function ReviewListPage() {
  // 展示所有待审核的任务
  // 按阶段分组：Research审核、大纲审核、章节审核、练习题审核
}

// app/admin/reviews/[id]/page.tsx
export default function ReviewDetailPage({ params }: { params: { id: string } }) {
  // 根据审核阶段展示不同的审核界面：
  
  // Research审核：展示搜索结果的列表，标注可信度
  // 大纲审核：展示章节大纲，可拖拽调整顺序
  // 章节审核：展示章节内容（Markdown），可预览
  // 练习题审核：展示各类型练习题
  
  // 通用操作：通过/拒绝/重新生成（带意见输入）
}
```

### 3.6 审核相关API

```typescript
// GET /api/admin/reviews?status=pending
// 获取待审核列表

// GET /api/admin/reviews/[id]
// 获取审核详情（包含reviewData）

// POST /api/admin/reviews/[id]/action
// body: { action: 'APPROVE' | 'REJECT' | 'REGENERATE', comment?: string }
// 提交审核结果

// GET /api/admin/reviews/history?generationId=xxx
// 获取某个任务的审核历史
```

### 3.7 状态定义更新

```typescript
// state.ts
export interface TutorialGenState {
  // ... 原有字段 ...
  
  // 审核相关
  currentReviewStage?: ReviewStage;
  pendingReviewId?: string;
  reviewFeedback?: string;  // 上次审核的修改意见
  
  // 章节审核专用
  chapterReviewIndex?: number;  // 当前正在审核第几章
}

// 工作流条件边
export function routeAfterReview(state: TutorialGenState): string {
  if (!state.currentReviewStage) {
    // 没有待审核，按正常流程
    return 'continue';
  }
  
  // 有待审核，检查是否已处理
  if (state.pendingReviewId) {
    return 'human_review';
  }
  
  return 'continue';
}
```

---

## 阶段四：练习题生成与审核

### 3.1 数据库Schema更新

#### 3.1.1 新增简答题类型

```prisma
enum ExerciseType {
  QUIZ        // 选择题
  CODING      // 编码题
  SHORT_ANSWER // 新增：简答题
}

// 新增简答题数据表
model ShortAnswerExercise {
  id            String   @id @default(cuid())
  exerciseId    String   @unique
  question      String   // 问题描述
  sampleAnswer  String   // 参考答案要点
  keyPoints     Json     // 评分要点（关键词/概念列表）
  difficulty    String   // easy/medium/hard
  
  exercise      Exercise @relation(fields: [exerciseId], references: [id], onDelete: Cascade)
}
```

#### 3.1.2 更新 Exercise 关联

```prisma
model Exercise {
  id              String              @id @default(cuid())
  chapterId       String
  type            ExerciseType
  requirement     ExerciseRequirement @default(REQUIRED)
  title           String
  description     String?
  order           Int
  createdAt       DateTime            @default(now())
  updatedAt       DateTime            @updatedAt
  
  // AI生成相关
  aiGenerated     Boolean             @default(false)
  generationId    String?             // 关联 TutorialGeneration

  chapter         Chapter             @relation(fields: [chapterId], references: [id], onDelete: Cascade)
  quizData        QuizExercise?
  codingData      CodingExercise?
  shortAnswerData ShortAnswerExercise?  // 新增
  submissions     ExerciseSubmission[]

  @@index([chapterId, order])
  @@index([chapterId, type])
}
```

### 3.2 练习题生成器节点

创建 `packages/shared/src/agents/nodes/exercise-generator.ts`：

```typescript
import { PrismaClient, ExerciseType, Chapter } from '@prisma/client';
import { TutorialGenState } from '../state.js';

interface ExerciseConfig {
  quizCount: number;        // 选择题数量
  codingCount: number;      // 编码题数量
  shortAnswerCount: number; // 简答题数量
}

const DEFAULT_EXERCISE_CONFIG: ExerciseConfig = {
  quizCount: 2,
  codingCount: 1,
  shortAnswerCount: 1,
};

export async function exerciseGeneratorNode(
  state: TutorialGenState,
  config: ExerciseConfig = DEFAULT_EXERCISE_CONFIG
): Promise<Partial<TutorialGenState>> {
  // 1. 获取当前章节及内容
  const chapter = await getCurrentChapter(state);
  
  // 2. 检查是否已有AI生成的练习题（幂等性）
  const existingCount = await prisma.exercise.count({
    where: { 
      chapterId: chapter.id,
      aiGenerated: true,
    },
  });
  
  if (existingCount > 0) {
    logger.info('Exercises already generated, skipping');
    return { status: GenerationStatus.EXERCISE_REVIEWING };
  }
  
  // 3. 分批生成三种类型的练习题
  const exercises: GeneratedExercise[] = [];
  
  // 3.1 生成选择题
  if (config.quizCount > 0) {
    const quizExercises = await generateQuizExercises(chapter, config.quizCount);
    exercises.push(...quizExercises);
  }
  
  // 3.2 生成编码题
  if (config.codingCount > 0) {
    const codingExercises = await generateCodingExercises(chapter, config.codingCount);
    exercises.push(...codingExercises);
  }
  
  // 3.3 生成简答题
  if (config.shortAnswerCount > 0) {
    const shortAnswerExercises = await generateShortAnswerExercises(chapter, config.shortAnswerCount);
    exercises.push(...shortAnswerExercises);
  }
  
  // 4. 保存到数据库
  await saveExercises(exercises, chapter.id, state.generationId);
  
  // 5. 进入练习题审核阶段
  return {
    status: GenerationStatus.EXERCISE_REVIEWING,
  };
}

// 生成选择题
async function generateQuizExercises(
  chapter: Chapter, 
  count: number
): Promise<GeneratedQuizExercise[]> {
  const prompt = generateQuizPrompt(chapter, count);
  const result = await llm.invoke(prompt);
  // 解析并验证
  return parseQuizResult(result);
}

// 生成编码题
async function generateCodingExercises(
  chapter: Chapter, 
  count: number
): Promise<GeneratedCodingExercise[]> {
  const prompt = generateCodingPrompt(chapter, count);
  const result = await llm.invoke(prompt);
  return parseCodingResult(result);
}

// 生成简答题
async function generateShortAnswerExercises(
  chapter: Chapter, 
  count: number
): Promise<GeneratedShortAnswerExercise[]> {
  const prompt = generateShortAnswerPrompt(chapter, count);
  const result = await llm.invoke(prompt);
  return parseShortAnswerResult(result);
}
```

### 3.3 练习题Prompt设计

创建 `packages/shared/src/agents/prompts/exercise-generator.ts`：

#### 3.3.1 选择题Prompt

```typescript
export function generateQuizPrompt(chapter: Chapter, count: number): string {
  return `你是专业的技术教育专家。请基于以下章节内容，设计 ${count} 道选择题。

## 章节信息

**标题**: ${chapter.title}
**内容摘要**: ${chapter.content?.slice(0, 2000) || 'N/A'}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}

## 设计要求

1. **考察目标**: 检验学习者对核心概念的理解
2. **难度分布**: 包含基础概念题和应用分析题
3. **选项设计**: 
   - 4个选项（A/B/C/D）
   - 干扰项要有迷惑性但明显错误
   - 避免"以上皆是"/"以上皆非"的选项
4. **题目数量**: ${count} 道

## 输出格式

返回 JSON 数组，每道题包含：
{
  "exercises": [
    {
      "title": "题目简短标题",
      "description": "题目描述（包含代码片段如果有）",
      "question": "问题本身",
      "options": ["选项A内容", "选项B内容", "选项C内容", "选项D内容"],
      "correctAnswer": "A",
      "explanation": "详细解释为什么选这个答案，以及其他选项为什么错"
    }
  ]
}`;
}
```

#### 3.3.2 编码题Prompt

```typescript
export function generateCodingPrompt(chapter: Chapter, count: number): string {
  return `你是专业的技术教育专家。请基于以下章节内容，设计 ${count} 道编程实践题。

## 章节信息

**标题**: ${chapter.title}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}
**代码示例**: 
${extractCodeBlocks(chapter).slice(0, 3).join('\n\n')}

## 设计要求

1. **考察目标**: 让学习者动手实践章节中的核心代码技能
2. **难度级别**: 中等（需要理解概念并应用）
3. **题目内容**:
   - 提供清晰的任务描述
   - 提供 starter code（有 todo 注释标记需要完成的部分）
   - 提供测试用例验证答案
4. **代码语言**: 与章节内容一致

## 输出格式

{
  "exercises": [
    {
      "title": "题目名称",
      "description": "任务描述和要求",
      "starterCode": "需要补全的代码，用 // TODO: 标记",
      "solution": "完整可运行的答案代码",
      "hints": ["提示1", "提示2"],
      "testCases": [
        {
          "input": "测试输入",
          "expectedOutput": "期望输出",
          "description": "测试说明"
        }
      ]
    }
  ]
}`;
}
```

#### 3.3.3 简答题Prompt

```typescript
export function generateShortAnswerPrompt(chapter: Chapter, count: number): string {
  return `你是专业的技术教育专家。请基于以下章节内容，设计 ${count} 道简答题。

## 章节信息

**标题**: ${chapter.title}
**内容摘要**: ${chapter.content?.slice(0, 1500) || 'N/A'}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}

## 设计要求

1. **考察目标**: 检验学习者对概念的理解深度和表达能力
2. **问题类型**:
   - "是什么"类：解释核心概念
   - "为什么"类：理解设计原理
   - "怎么做"类：描述实现步骤
   - "对比"类：比较相似概念的差异
3. **参考答案**: 提供评分要点（关键词列表），便于自动评分

## 输出格式

{
  "exercises": [
    {
      "title": "题目名称",
      "question": "问题描述",
      "sampleAnswer": "参考答案要点",
      "keyPoints": ["必须包含的关键词1", "关键词2", "关键词3"],
      "difficulty": "easy|medium|hard"
    }
  ]
}`;
}
```

### 3.4 练习题审核节点

创建 `packages/shared/src/agents/nodes/exercise-reviewer.ts`：

```typescript
import { PrismaClient, Exercise, ExerciseType } from '@prisma/client';
import { TutorialGenState } from '../state.js';

interface ExerciseReviewResult {
  isValid: boolean;
  issues: ExerciseIssue[];
  fixedExercises?: Partial<Exercise>[];
}

interface ExerciseIssue {
  exerciseId: string;
  type: 'accuracy' | 'clarity' | 'difficulty' | 'relevance';
  severity: 'error' | 'warning';
  description: string;
  suggestion: string;
}

export async function exerciseReviewerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  // 1. 获取当前章节的所有AI生成练习题
  const exercises = await prisma.exercise.findMany({
    where: {
      chapter: {
        generationId: state.generationId,
      },
      aiGenerated: true,
    },
    include: {
      quizData: true,
      codingData: { include: { testCases: true } },
      shortAnswerData: true,
    },
  });
  
  // 2. 获取章节内容用于验证
  const chapter = await prisma.chapter.findFirst({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
    skip: state.currentChapterIndex,
  });
  
  // 3. 审核练习题
  const reviewResult = await reviewExercises(exercises, chapter);
  
  // 4. 根据审核结果处理
  if (reviewResult.isValid) {
    // 审核通过，标记为就绪
    await prisma.exercise.updateMany({
      where: { 
        id: { in: exercises.map(e => e.id) },
      },
      data: { 
        // 可添加审核状态字段
      },
    });
    
    // 进入下一章或完成
    const nextIndex = state.currentChapterIndex + 1;
    const totalChapters = await prisma.chapter.count({
      where: { generationId: state.generationId },
    });
    
    if (nextIndex >= totalChapters) {
      return {
        status: GenerationStatus.PENDING_REVIEW,
        currentChapterIndex: 0, // 重置以便后续流程
      };
    }
    
    return {
      status: GenerationStatus.GENERATING_EXERCISES, // 继续下一章
      currentChapterIndex: nextIndex,
    };
  }
  
  // 5. 审核不通过，需要修复
  if (reviewResult.fixedExercises) {
    // 自动修复简单问题
    await applyExerciseFixes(reviewResult.fixedExercises);
  }
  
  // 返回需要重新生成的信息
  return {
    status: GenerationStatus.GENERATING_EXERCISES,
    exerciseReviewResult: reviewResult,
  };
}

async function reviewExercises(
  exercises: Exercise[],
  chapter: Chapter
): Promise<ExerciseReviewResult> {
  const prompt = generateExerciseReviewPrompt(exercises, chapter);
  const result = await llm.invoke(prompt);
  return parseReviewResult(result);
}
```

### 3.5 练习题审核Prompt

创建 `packages/shared/src/agents/prompts/exercise-reviewer.ts`：

```typescript
export function generateExerciseReviewPrompt(
  exercises: Exercise[],
  chapter: Chapter
): string {
  const exercisesText = exercises.map((e, i) => {
    let details = '';
    if (e.type === 'QUIZ' && e.quizData) {
      details = `选择题：${e.quizData.question}\n选项：${e.quizData.options.join(', ')}\n正确答案：${e.quizData.correctAnswer}`;
    } else if (e.type === 'CODING' && e.codingData) {
      details = `编程题：${e.codingData.starterCode?.slice(0, 300)}...`;
    } else if (e.type === 'SHORT_ANSWER' && e.shortAnswerData) {
      details = `简答题：${e.shortAnswerData.question}`;
    }
    
    return `${i + 1}. [${e.type}] ${e.title}\n${details}`;
  }).join('\n\n');

  return `你是严格的技术教育审核专家。请审核以下练习题是否符合质量标准。

## 章节内容

**标题**: ${chapter.title}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}
**内容摘要**: ${chapter.content?.slice(0, 1500) || 'N/A'}

## 待审核的练习题

${exercisesText}

## 审核标准

### 1. 准确性（一票否决）
- 答案必须正确无误
- 选择题的正确选项必须明确
- 代码题必须可运行且通过测试用例

### 2. 相关性
- 题目必须基于章节内容
- 考察的是核心知识点而非细枝末节

### 3. 清晰度
- 题目描述明确无歧义
- 选项/代码/问题表述清晰

### 4. 难度合理
- 符合章节定位和目标受众
- 有区分度，不过于简单或复杂

## 输出格式

{
  "isValid": true|false,
  "issues": [
    {
      "exerciseId": "题目序号或ID",
      "type": "accuracy|clarity|difficulty|relevance",
      "severity": "error|warning",
      "description": "问题描述",
      "suggestion": "修改建议"
    }
  ],
  "summary": "总体评价和改进建议"
}`;
}
```

### 3.6 工作流状态更新

```typescript
// 更新 GenerationStatus 枚举
enum GenerationStatus {
  RESEARCHING
  PLANNING
  WRITING
  VALIDATING
  GENERATING_EXERCISES  // 新增：生成练习题
  EXERCISE_REVIEWING    // 新增：练习题审核
  PENDING_REVIEW
  APPROVED
  REJECTED
  FAILED
}
```

### 3.7 工作流图更新

```
Writing → Validating → Generating Exercises → Exercise Reviewing
                                                          ↓
                              (审核通过) → 下一章/完成 → PENDING_REVIEW
                              (审核不通过) → 重新生成
```

---

## 完整实施顺序

1. **数据库迁移**
   - SearchResult 添加可信度字段
   - Exercise 添加 aiGenerated 和 generationId
   - 新增 ShortAnswerExercise 表
   - 新增 SourceType 枚举，更新 ExerciseType 枚举

2. **Research & Planner 增强**
   - 创建 official-sources.ts 配置
   - 更新 research.ts 实现分层过滤
   - 更新 planner.ts prompt

3. **Writer 增强**
   - 更新 writer.ts 实现针对性检索
   - 更新 writer.ts prompt

4. **练习题系统**
   - 创建 exercise-generator.ts 节点
   - 创建 exercise-generator.ts prompt
   - 创建 exercise-reviewer.ts 节点
   - 创建 exercise-reviewer.ts prompt

5. **工作流集成**
   - 更新 state.ts 状态定义
   - 更新工作流图，添加新节点路由

6. **管理后台UI**
   - 课程列表页增强（链接到详情）
   - 课程详情页（含发布功能）
   - 章节详情页（含内容预览、发布、重新生成）
   - 练习题管理组件

7. **测试验证**
   - 端到端测试完整流程

---

## 阶段五：练习题生成与审核

### 5.1 数据库Schema更新

#### 5.1.1 新增简答题类型

```prisma
enum ExerciseType {
  QUIZ        // 选择题
  CODING      // 编码题
  SHORT_ANSWER // 新增：简答题
}

// 新增简答题数据表
model ShortAnswerExercise {
  id            String   @id @default(cuid())
  exerciseId    String   @unique
  question      String   // 问题描述
  sampleAnswer  String   // 参考答案要点
  keyPoints     Json     // 评分要点（关键词/概念列表）
  difficulty    String   // easy/medium/hard
  
  exercise      Exercise @relation(fields: [exerciseId], references: [id], onDelete: Cascade)
}
```

#### 5.1.2 更新 Exercise 关联

```prisma
model Exercise {
  id              String              @id @default(cuid())
  chapterId       String
  type            ExerciseType
  requirement     ExerciseRequirement @default(REQUIRED)
  title           String
  description     String?
  order           Int
  createdAt       DateTime            @default(now())
  updatedAt       DateTime            @updatedAt
  
  // AI生成相关
  aiGenerated     Boolean             @default(false)
  generationId    String?             // 关联 TutorialGeneration

  chapter         Chapter             @relation(fields: [chapterId], references: [id], onDelete: Cascade)
  quizData        QuizExercise?
  codingData      CodingExercise?
  shortAnswerData ShortAnswerExercise?  // 新增
  submissions     ExerciseSubmission[]

  @@index([chapterId, order])
  @@index([chapterId, type])
}
```

### 5.2 练习题生成器节点

创建 `packages/shared/src/agents/nodes/exercise-generator.ts`：

```typescript
import { PrismaClient, ExerciseType, Chapter } from '@prisma/client';
import { TutorialGenState } from '../state.js';

interface ExerciseConfig {
  quizCount: number;        // 选择题数量
  codingCount: number;      // 编码题数量
  shortAnswerCount: number; // 简答题数量
}

const DEFAULT_EXERCISE_CONFIG: ExerciseConfig = {
  quizCount: 2,
  codingCount: 1,
  shortAnswerCount: 1,
};

export async function exerciseGeneratorNode(
  state: TutorialGenState,
  config: ExerciseConfig = DEFAULT_EXERCISE_CONFIG
): Promise<Partial<TutorialGenState>> {
  // 1. 获取当前章节及内容
  const chapter = await getCurrentChapter(state);
  
  // 2. 检查是否已有AI生成的练习题（幂等性）
  const existingCount = await prisma.exercise.count({
    where: { 
      chapterId: chapter.id,
      aiGenerated: true,
    },
  });
  
  if (existingCount > 0) {
    logger.info('Exercises already generated, skipping');
    return { status: GenerationStatus.EXERCISE_REVIEWING };
  }
  
  // 3. 分批生成三种类型的练习题
  const exercises: GeneratedExercise[] = [];
  
  // 3.1 生成选择题
  if (config.quizCount > 0) {
    const quizExercises = await generateQuizExercises(chapter, config.quizCount);
    exercises.push(...quizExercises);
  }
  
  // 3.2 生成编码题
  if (config.codingCount > 0) {
    const codingExercises = await generateCodingExercises(chapter, config.codingCount);
    exercises.push(...codingExercises);
  }
  
  // 3.3 生成简答题
  if (config.shortAnswerCount > 0) {
    const shortAnswerExercises = await generateShortAnswerExercises(chapter, config.shortAnswerCount);
    exercises.push(...shortAnswerExercises);
  }
  
  // 4. 保存到数据库
  await saveExercises(exercises, chapter.id, state.generationId);
  
  // 5. 进入练习题审核阶段
  return {
    status: GenerationStatus.EXERCISE_REVIEWING,
  };
}

// 生成选择题
async function generateQuizExercises(
  chapter: Chapter, 
  count: number
): Promise<GeneratedQuizExercise[]> {
  const prompt = generateQuizPrompt(chapter, count);
  const result = await llm.invoke(prompt);
  // 解析并验证
  return parseQuizResult(result);
}

// 生成编码题
async function generateCodingExercises(
  chapter: Chapter, 
  count: number
): Promise<GeneratedCodingExercise[]> {
  const prompt = generateCodingPrompt(chapter, count);
  const result = await llm.invoke(prompt);
  return parseCodingResult(result);
}

// 生成简答题
async function generateShortAnswerExercises(
  chapter: Chapter, 
  count: number
): Promise<GeneratedShortAnswerExercise[]> {
  const prompt = generateShortAnswerPrompt(chapter, count);
  const result = await llm.invoke(prompt);
  return parseShortAnswerResult(result);
}
```

### 5.3 练习题Prompt设计

创建 `packages/shared/src/agents/prompts/exercise-generator.ts`：

#### 5.3.1 选择题Prompt

```typescript
export function generateQuizPrompt(chapter: Chapter, count: number): string {
  return `你是专业的技术教育专家。请基于以下章节内容，设计 ${count} 道选择题。

## 章节信息

**标题**: ${chapter.title}
**内容摘要**: ${chapter.content?.slice(0, 2000) || 'N/A'}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}

## 设计要求

1. **考察目标**: 检验学习者对核心概念的理解
2. **难度分布**: 包含基础概念题和应用分析题
3. **选项设计**: 
   - 4个选项（A/B/C/D）
   - 干扰项要有迷惑性但明显错误
   - 避免"以上皆是"/"以上皆非"的选项
4. **题目数量**: ${count} 道

## 输出格式

返回 JSON 数组，每道题包含：
{
  "exercises": [
    {
      "title": "题目简短标题",
      "description": "题目描述（包含代码片段如果有）",
      "question": "问题本身",
      "options": ["选项A内容", "选项B内容", "选项C内容", "选项D内容"],
      "correctAnswer": "A",
      "explanation": "详细解释为什么选这个答案，以及其他选项为什么错"
    }
  ]
}`;
}
```

#### 5.3.2 编码题Prompt

```typescript
export function generateCodingPrompt(chapter: Chapter, count: number): string {
  return `你是专业的技术教育专家。请基于以下章节内容，设计 ${count} 道编程实践题。

## 章节信息

**标题**: ${chapter.title}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}
**代码示例**: 
${extractCodeBlocks(chapter).slice(0, 3).join('\n\n')}

## 设计要求

1. **考察目标**: 让学习者动手实践章节中的核心代码技能
2. **难度级别**: 中等（需要理解概念并应用）
3. **题目内容**:
   - 提供清晰的任务描述
   - 提供 starter code（有 todo 注释标记需要完成的部分）
   - 提供测试用例验证答案
4. **代码语言**: 与章节内容一致

## 输出格式

{
  "exercises": [
    {
      "title": "题目名称",
      "description": "任务描述和要求",
      "starterCode": "需要补全的代码，用 // TODO: 标记",
      "solution": "完整可运行的答案代码",
      "hints": ["提示1", "提示2"],
      "testCases": [
        {
          "input": "测试输入",
          "expectedOutput": "期望输出",
          "description": "测试说明"
        }
      ]
    }
  ]
}`;
}
```

#### 5.3.3 简答题Prompt

```typescript
export function generateShortAnswerPrompt(chapter: Chapter, count: number): string {
  return `你是专业的技术教育专家。请基于以下章节内容，设计 ${count} 道简答题。

## 章节信息

**标题**: ${chapter.title}
**内容摘要**: ${chapter.content?.slice(0, 1500) || 'N/A'}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}

## 设计要求

1. **考察目标**: 检验学习者对概念的理解深度和表达能力
2. **问题类型**:
   - "是什么"类：解释核心概念
   - "为什么"类：理解设计原理
   - "怎么做"类：描述实现步骤
   - "对比"类：比较相似概念的差异
3. **参考答案**: 提供评分要点（关键词列表），便于自动评分

## 输出格式

{
  "exercises": [
    {
      "title": "题目名称",
      "question": "问题描述",
      "sampleAnswer": "参考答案要点",
      "keyPoints": ["必须包含的关键词1", "关键词2", "关键词3"],
      "difficulty": "easy|medium|hard"
    }
  ]
}`;
}
```

### 5.4 练习题审核节点

创建 `packages/shared/src/agents/nodes/exercise-reviewer.ts`：

```typescript
import { PrismaClient, Exercise, ExerciseType } from '@prisma/client';
import { TutorialGenState } from '../state.js';

interface ExerciseReviewResult {
  isValid: boolean;
  issues: ExerciseIssue[];
  fixedExercises?: Partial<Exercise>[];
}

interface ExerciseIssue {
  exerciseId: string;
  type: 'accuracy' | 'clarity' | 'difficulty' | 'relevance';
  severity: 'error' | 'warning';
  description: string;
  suggestion: string;
}

export async function exerciseReviewerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  // 1. 获取当前章节的所有AI生成练习题
  const exercises = await prisma.exercise.findMany({
    where: {
      chapter: {
        generationId: state.generationId,
      },
      aiGenerated: true,
    },
    include: {
      quizData: true,
      codingData: { include: { testCases: true } },
      shortAnswerData: true,
    },
  });
  
  // 2. 获取章节内容用于验证
  const chapter = await prisma.chapter.findFirst({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
    skip: state.currentChapterIndex,
  });
  
  // 3. 审核练习题
  const reviewResult = await reviewExercises(exercises, chapter);
  
  // 4. 根据审核结果处理
  if (reviewResult.isValid) {
    // 审核通过，标记为就绪
    await prisma.exercise.updateMany({
      where: { 
        id: { in: exercises.map(e => e.id) },
      },
      data: { 
        // 可添加审核状态字段
      },
    });
    
    // 进入下一章或完成
    const nextIndex = state.currentChapterIndex + 1;
    const totalChapters = await prisma.chapter.count({
      where: { generationId: state.generationId },
    });
    
    if (nextIndex >= totalChapters) {
      return {
        status: GenerationStatus.PENDING_REVIEW,
        currentChapterIndex: 0, // 重置以便后续流程
      };
    }
    
    return {
      status: GenerationStatus.GENERATING_EXERCISES, // 继续下一章
      currentChapterIndex: nextIndex,
    };
  }
  
  // 5. 审核不通过，需要修复
  if (reviewResult.fixedExercises) {
    // 自动修复简单问题
    await applyExerciseFixes(reviewResult.fixedExercises);
  }
  
  // 返回需要重新生成的信息
  return {
    status: GenerationStatus.GENERATING_EXERCISES,
    exerciseReviewResult: reviewResult,
  };
}

async function reviewExercises(
  exercises: Exercise[],
  chapter: Chapter
): Promise<ExerciseReviewResult> {
  const prompt = generateExerciseReviewPrompt(exercises, chapter);
  const result = await llm.invoke(prompt);
  return parseReviewResult(result);
}
```

### 5.5 练习题审核Prompt

创建 `packages/shared/src/agents/prompts/exercise-reviewer.ts`：

```typescript
export function generateExerciseReviewPrompt(
  exercises: Exercise[],
  chapter: Chapter
): string {
  const exercisesText = exercises.map((e, i) => {
    let details = '';
    if (e.type === 'QUIZ' && e.quizData) {
      details = `选择题：${e.quizData.question}\n选项：${e.quizData.options.join(', ')}\n正确答案：${e.quizData.correctAnswer}`;
    } else if (e.type === 'CODING' && e.codingData) {
      details = `编程题：${e.codingData.starterCode?.slice(0, 300)}...`;
    } else if (e.type === 'SHORT_ANSWER' && e.shortAnswerData) {
      details = `简答题：${e.shortAnswerData.question}`;
    }
    
    return `${i + 1}. [${e.type}] ${e.title}\n${details}`;
  }).join('\n\n');

  return `你是严格的技术教育审核专家。请审核以下练习题是否符合质量标准。

## 章节内容

**标题**: ${chapter.title}
**关键知识点**: ${(chapter.keyPoints as string[]).join(', ')}
**内容摘要**: ${chapter.content?.slice(0, 1500) || 'N/A'}

## 待审核的练习题

${exercisesText}

## 审核标准

### 1. 准确性（一票否决）
- 答案必须正确无误
- 选择题的正确选项必须明确
- 代码题必须可运行且通过测试用例

### 2. 相关性
- 题目必须基于章节内容
- 考察的是核心知识点而非细枝末节

### 3. 清晰度
- 题目描述明确无歧义
- 选项/代码/问题表述清晰

### 4. 难度合理
- 符合章节定位和目标受众
- 有区分度，不过于简单或复杂

## 输出格式

{
  "isValid": true|false,
  "issues": [
    {
      "exerciseId": "题目序号或ID",
      "type": "accuracy|clarity|difficulty|relevance",
      "severity": "error|warning",
      "description": "问题描述",
      "suggestion": "修改建议"
    }
  ],
  "summary": "总体评价和改进建议"
}`;
}
```

---

## 阶段六：管理后台UI

### 4.1 页面路由结构

```
/admin
  ├── courses/              # 课程列表（现有首页迁移）
  ├── courses/[id]/         # 课程详情页
  ├── chapters/[id]/        # 章节详情页
  └── layout.tsx            # 管理后台布局
```

### 4.2 课程详情页 (`/admin/courses/[id]/page.tsx`)

**功能需求：**
- 展示课程基本信息（标题、描述、创建时间、状态）
- 章节列表（可点击进入章节详情）
- 发布/取消发布课程按钮
- 统计信息（章节数、练习题数、总阅读量）

**API需求：**
```typescript
// GET /api/admin/courses/[id]
interface CourseDetailResponse {
  id: string;
  slug: string;
  title: string;
  description: string;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
  chapters: {
    id: string;
    order: number;
    title: string;
    isPublished: boolean;
    estimatedTime: number;
    exerciseCount: number;
    aiGenerationStatus: string;
  }[];
  stats: {
    totalChapters: number;
    publishedChapters: number;
    totalExercises: number;
  };
}

// POST /api/admin/courses/[id]/publish
// POST /api/admin/courses/[id]/unpublish
```

### 4.3 章节详情页 (`/admin/chapters/[id]/page.tsx`)

**功能需求：**
- 展示章节内容（Markdown 渲染）
- 展示代码块
- 练习题列表（按类型分组）
- 操作按钮：
  - 发布/取消发布章节
  - 重新生成章节（调用重新生成API）
  - 编辑内容（可选，V1可不实现）

**API需求：**
```typescript
// GET /api/admin/chapters/[id]
interface ChapterDetailResponse {
  id: string;
  courseId: string;
  courseTitle: string;
  order: number;
  title: string;
  description: string;
  content: string;           // Markdown 格式
  isPublished: boolean;
  estimatedTime: number;
  aiGenerationStatus: string;
  codeBlocks: {
    language: string;
    code: string;
    description: string;
  }[];
  exercises: {
    id: string;
    type: 'QUIZ' | 'CODING' | 'SHORT_ANSWER';
    title: string;
    isPublished: boolean;
    order: number;
  }[];
}

// POST /api/admin/chapters/[id]/publish
// POST /api/admin/chapters/[id]/unpublish
// POST /api/admin/chapters/[id]/regenerate
// POST /api/admin/exercises/[id]/publish
// POST /api/admin/exercises/[id]/unpublish
```

### 4.4 练习题展示组件

**选择题展示：**
```typescript
interface QuizExerciseDisplayProps {
  exercise: {
    id: string;
    title: string;
    question: string;
    options: string[];
    correctAnswer: string;
    explanation: string;
    isPublished: boolean;
  };
  onTogglePublish: () => void;
}
```

**编码题展示：**
```typescript
interface CodingExerciseDisplayProps {
  exercise: {
    id: string;
    title: string;
    description: string;
    starterCode: string;
    solution: string;
    hints: string[];
    testCases: {
      input: string;
      expectedOutput: string;
      description: string;
    }[];
    isPublished: boolean;
  };
  onTogglePublish: () => void;
}
```

**简答题展示：**
```typescript
interface ShortAnswerExerciseDisplayProps {
  exercise: {
    id: string;
    title: string;
    question: string;
    sampleAnswer: string;
    keyPoints: string[];
    difficulty: string;
    isPublished: boolean;
  };
  onTogglePublish: () => void;
}
```

### 4.5 导航结构

```typescript
// /admin/layout.tsx
export default function AdminLayout({ children }) {
  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="w-64 bg-gray-900 text-white p-4">
        <h1 className="text-xl font-bold mb-6">管理后台</h1>
        <nav className="space-y-2">
          <Link href="/admin/courses" className="block px-4 py-2 rounded hover:bg-gray-800">
            课程管理
          </Link>
          {/* 可扩展：用户管理、统计分析等 */}
        </nav>
      </aside>
      
      {/* Main Content */}
      <main className="flex-1 bg-gray-50">
        {children}
      </main>
    </div>
  );
}
```

### 4.6 页面实现要点

#### 课程详情页组件结构
```typescript
// app/admin/courses/[id]/page.tsx
export default function CourseDetailPage({ params }: { params: { id: string } }) {
  // 1. 获取课程数据
  // 2. 状态管理（发布中、重新生成中）
  // 3. 渲染：
  //    - 头部：标题 + 操作按钮
  //    - 统计卡片
  //    - 章节列表表格（支持排序、进入详情）
}
```

#### 章节详情页组件结构
```typescript
// app/admin/chapters/[id]/page.tsx
export default function ChapterDetailPage({ params }: { params: { id: string } }) {
  // 1. 获取章节数据
  // 2. Tab切换：内容预览 | 练习题
  // 3. 内容预览：Markdown渲染 + 代码高亮
  // 4. 练习题：按类型分组展示
  // 5. 操作栏：发布、重新生成
}
```

### 4.7 重新生成章节流程

```typescript
// 重新生成章节时调用
async function regenerateChapter(chapterId: string) {
  // 1. 确认对话框：提醒会覆盖现有内容
  // 2. 调用 API: POST /api/admin/chapters/[id]/regenerate
  // 3. 显示生成中状态
  // 4. 轮询检查状态
  // 5. 完成后刷新页面
}
```

API实现逻辑：
```typescript
// 在workflow中新增重新生成单个章节的能力
// 可以复用现有的writer节点，但需要：
// 1. 接受 chapterId 参数
// 2. 只重新生成指定章节
// 3. 保持其他章节不变
```

---

## 完整实施顺序

1. **数据库迁移**
   - SearchResult 添加可信度字段
   - Exercise 添加 aiGenerated 和 generationId
   - 新增 ShortAnswerExercise 表
   - 新增 SourceType 枚举，更新 ExerciseType 枚举
   - **新增 GenerationReview 表**
   - **更新 TutorialGeneration 添加审核相关字段**

2. **Research & Planner 增强**
   - 创建 official-sources.ts 配置
   - 更新 research.ts 实现分层过滤
   - 更新 planner.ts prompt

3. **Writer 增强**
   - 更新 writer.ts 实现针对性检索
   - 更新 writer.ts prompt

4. **人工审核机制** ⭐ 新增
   - 创建 human-review.ts 节点
   - 更新各AI节点完成后创建审核记录
   - 更新状态流转逻辑

5. **练习题系统**
   - 创建 exercise-generator.ts 节点
   - 创建 exercise-generator.ts prompt
   - 创建 exercise-reviewer.ts 节点
   - 创建 exercise-reviewer.ts prompt

6. **工作流集成**
   - 更新 state.ts 状态定义
   - 更新工作流图，添加审核节点路由

7. **管理后台UI**
   - 创建 /admin 布局
   - **创建审核页面 (/admin/reviews)** ⭐ 新增
   - 创建课程详情页 (/admin/courses/[id])
   - 创建章节详情页 (/admin/chapters/[id])
   - 创建练习题展示组件
   - 实现审核相关API

8. **测试验证**
   - 端到端测试完整流程
