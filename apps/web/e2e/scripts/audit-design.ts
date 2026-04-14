import { chromium, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { mockWorkerHealthy, mockGenerationStatus, mockGenerationsList } from '../utils/mock-api';
import {
  createGeneration,
  createClarificationQuestion,
  createScheme,
  createSearchResult,
} from '../fixtures/generation-factories';
import { seedAdminData, cleanupAdminData, e2eTestIds } from '../utils/db-seed';
import { prisma } from '@agent/shared/db';

const OUTPUT_DIR = path.join(__dirname, '../audit-data');
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

type AuditPage = {
  designId: string;
  designName: string;
  route: string;
  setup: (page: Page) => Promise<void>;
};

async function getReviewId(generationId: string): Promise<string | null> {
  const review = await prisma.generationReview.findFirst({
    where: { generationId },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  return review?.id ?? null;
}

const PAGES: AuditPage[] = [
  // Client pages
  {
    designId: 'iWaLT',
    designName: '01 - 首页',
    route: '/',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationsList(page, [
        createGeneration({ id: 'g1', status: 'PENDING_REVIEW', currentReviewStage: 'REQUIREMENT_CLARIFICATION', createdAt: '2024-01-15T02:30:00.000Z', chapterCount: 8 }),
        { ...createGeneration({ id: 'g2' }), topic: 'Python 数据分析入门', status: 'APPROVED', createdAt: '2024-01-14T08:45:00.000Z', chapterCount: 6 },
      ]);
    },
  },
  {
    designId: 'EQ5FQ',
    designName: '01b - 创建课程页',
    route: '/generations/new',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
    },
  },
  {
    designId: 'gEgIL',
    designName: '02 - 任务详情页',
    route: '/generations/gen-e2e-base',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-base',
        createGeneration({
          id: 'gen-e2e-base',
          status: 'PENDING_REVIEW',
          currentReviewStage: 'REQUIREMENT_CLARIFICATION',
          pendingReview: {
            id: 'review-schemes',
            stage: 'REQUIREMENT_CLARIFICATION',
            reviewData: {
              type: 'schemes',
              schemes: [
                { ...createScheme(), id: 'scheme-a', title: '方案 A：React 进阶实战', description: '面向有基础的前端开发者，通过实战项目掌握 Hooks、状态管理、性能优化等核心技能', targetAudience: '前端开发者', estimatedDuration: '12小时' },
                { ...createScheme(), id: 'scheme-b', title: '方案 B：React 全栈开发', description: '从 React 基础到 Next.js 全栈开发，包含 SSR、API 路由、数据库集成等完整技能栈', targetAudience: '全栈初学者', estimatedDuration: '20小时' },
              ],
            },
            createdAt: '2024-01-15T08:00:00.000Z',
          },
        })
      );
    },
  },
  {
    designId: 'tv9mv',
    designName: '02b - 需求澄清-问题',
    route: '/generations/gen-e2e-clarification-q',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-clarification-q',
        createGeneration({
          id: 'gen-e2e-clarification-q',
          status: 'PENDING_REVIEW',
          currentReviewStage: 'REQUIREMENT_CLARIFICATION',
          clarificationQuestions: [
            createClarificationQuestion(),
            { ...createClarificationQuestion(), id: 'q2', text: '你的学习目标是什么？', type: 'text' },
          ],
        })
      );
    },
  },
  {
    designId: 'x30FI',
    designName: '02c - 研究审核-结果',
    route: '/generations/gen-e2e-research-review',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-research-review',
        createGeneration({
          id: 'gen-e2e-research-review',
          status: 'PENDING_REVIEW',
          currentReviewStage: 'RESEARCH_REVIEW',
          pendingReview: {
            id: 'review-research',
            stage: 'RESEARCH_REVIEW',
            reviewData: {
              searchResults: [
                createSearchResult(),
                { ...createSearchResult(), title: 'MDN Web Docs - React Tutorial', url: 'https://developer.mozilla.org', isOfficial: false, domainScore: 88, snippet: 'A comprehensive guide to React fundamentals from Mozilla...' },
              ],
              totalFound: 12,
              selectedCount: 8,
            },
            createdAt: '2024-01-15T08:00:00.000Z',
          },
        })
      );
    },
  },
  {
    designId: 'fmAWW',
    designName: '02d - 大纲审核',
    route: '/generations/gen-e2e-outline-review',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-outline-review',
        createGeneration({
          id: 'gen-e2e-outline-review',
          status: 'PENDING_REVIEW',
          currentReviewStage: 'OUTLINE_REVIEW',
          pendingReview: {
            id: 'review-outline',
            stage: 'OUTLINE_REVIEW',
            reviewData: {
              chapterCount: 3,
              chapters: [
                { order: 1, title: 'React 基础与 JSX', description: '介绍 React 核心概念、JSX 语法、组件化思想', estimatedReadTime: 45, keyPoints: ['组件化', '声明式 UI'] },
                { order: 2, title: '组件与 Props', description: '深入理解组件复用、Props 传递与类型检查', estimatedReadTime: 50, keyPoints: ['语法', '表达式'] },
                { order: 3, title: 'State 与生命周期', description: '掌握 useState、useEffect 及类组件生命周期', estimatedReadTime: 55, keyPoints: ['useState', 'useEffect'] },
              ],
            },
            createdAt: '2024-01-15T08:00:00.000Z',
          },
        })
      );
    },
  },
  {
    designId: 'KSeqo',
    designName: '02e - 章节审核',
    route: '/generations/gen-e2e-chapter-review',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      // Chapter review on client side may just show a hint; we mock it to reflect actual implementation
      await mockGenerationStatus(
        page,
        'gen-e2e-chapter-review',
        createGeneration({
          id: 'gen-e2e-chapter-review',
          status: 'PENDING_REVIEW',
          currentReviewStage: 'CHAPTER_REVIEW',
          pendingReview: {
            id: 'review-chapter',
            stage: 'CHAPTER_REVIEW',
            reviewData: {
              chapterIndex: 2,
              chapterId: 'ch-placeholder',
              chapterTitle: 'React Hooks 详解',
              chapterContent: '## 什么是 React Hooks\n\nHooks 是 React 16.8 引入的新特性，它允许你在不编写 class 的情况下使用 state 和其他 React 特性。\n\n### useState\n\nuseState 是最常用的 Hook，用于在函数组件中添加状态。\n\n```jsx\nconst [count, setCount] = useState(0);\n```\n\n### useEffect\n\nuseEffect 用于处理副作用，比如数据获取、订阅或手动修改 DOM。\n\n### 规则\n\n* 只在最顶层调用 Hook\n* 只在 React 函数中调用 Hook\n\n### 常见错误\n\n不要在循环、条件或嵌套函数中调用 Hook。这会导致 React 无法正确追踪 Hook 的调用顺序。',
            },
            createdAt: '2024-01-15T08:00:00.000Z',
          },
        })
      );
    },
  },
  {
    designId: 'bprnQ',
    designName: '02f - 写作验证中',
    route: '/generations/gen-e2e-researching',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-researching',
        createGeneration({ id: 'gen-e2e-researching', status: 'RESEARCHING', totalChapterCount: 8, readyChapterCount: 5 })
      );
    },
  },
  {
    designId: 'uQGyw',
    designName: '02g - 已完成',
    route: '/generations/gen-e2e-approved',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-approved',
        createGeneration({ id: 'gen-e2e-approved', status: 'APPROVED', totalChapterCount: 8, estimatedDuration: '12 小时' })
      );
    },
  },
  {
    designId: 'blJ7H',
    designName: '02h - 已拒绝',
    route: '/generations/gen-e2e-rejected',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-rejected',
        createGeneration({ id: 'gen-e2e-rejected', status: 'REJECTED', rejectionReason: '大纲结构与目标受众不匹配，请重新创建并补充更详细的受众描述' })
      );
    },
  },
  {
    designId: 'r1A7L',
    designName: '02i - 生成失败',
    route: '/generations/gen-e2e-failed',
    setup: async (page) => {
      await mockWorkerHealthy(page, 2);
      await mockGenerationStatus(
        page,
        'gen-e2e-failed',
        createGeneration({ id: 'gen-e2e-failed', status: 'FAILED', errorMessage: 'AI 写作节点超时，可能是内容复杂度过高' })
      );
    },
  },
];

async function extractVisibleTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const fn = new Function(`
      const texts = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const tag = parent.tagName.toLowerCase();
          if (tag === 'script' || tag === 'style' || tag === 'noscript') return NodeFilter.FILTER_REJECT;
          const style = window.getComputedStyle(parent);
          if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
          const text = (node.textContent || '').trim();
          if (text.length > 0 && text.length <= 200) return NodeFilter.FILTER_ACCEPT;
          return NodeFilter.FILTER_REJECT;
        },
      });
      let node;
      while ((node = walker.nextNode())) {
        const t = (node.textContent || '').trim();
        if (t && !texts.includes(t)) texts.push(t);
      }
      return texts;
    `);
    return fn();
  });
}

async function main() {
  await cleanupAdminData();
  await seedAdminData();

  // Resolve dynamic admin review routes
  const adminReviewPages: AuditPage[] = [];
  const adminReviews = [
    { designId: 'u7QV5', designName: '03 - 管理员审核页 (搜索结果)', genId: e2eTestIds.generationResearchReview, stageHint: 'research' },
    { designId: 'psrUk', designName: '03b - 管理员-大纲审核', genId: e2eTestIds.generationOutlineReview, stageHint: 'outline' },
    { designId: 'VntFo', designName: '03c - 管理员-章节审核', genId: e2eTestIds.generationChapterReview, stageHint: 'chapter' },
    { designId: 'WwAJw', designName: '03d - 管理员-习题审核', genId: e2eTestIds.generationExerciseReview, stageHint: 'exercise' },
  ];

  for (const ar of adminReviews) {
    const reviewId = await getReviewId(ar.genId);
    if (!reviewId) {
      console.warn(`Review not found for ${ar.genId}, skipping ${ar.designName}`);
      continue;
    }
    adminReviewPages.push({
      designId: ar.designId,
      designName: ar.designName,
      route: `/admin/reviews/${reviewId}`,
      setup: async () => {},
    });
  }

  const allPages = [...PAGES, ...adminReviewPages];

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: BASE_URL });

  const results: Record<string, { designName: string; route: string; url: string; texts: string[] }> = {};

  for (const pageConfig of allPages) {
    const page = await context.newPage();
    await pageConfig.setup(page);
    const url = `${BASE_URL}${pageConfig.route}`;
    await page.goto(url);
    await page.waitForTimeout(1200);
    const texts = await extractVisibleTexts(page);
    results[pageConfig.designId] = {
      designName: pageConfig.designName,
      route: pageConfig.route,
      url: page.url(),
      texts,
    };
    await page.close();
  }

  await browser.close();
  await cleanupAdminData();

  const outPath = path.join(OUTPUT_DIR, 'dom-texts.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log('DOM audit written to', outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
