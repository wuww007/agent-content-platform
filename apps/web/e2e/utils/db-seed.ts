import { prisma } from '@agent/shared/db';

export const e2eTestIds = {
  generationResearchReview: 'gen-research-review',
  generationOutlineReview: 'gen-outline-review',
  generationChapterReview: 'gen-chapter-review',
  generationExerciseReview: 'gen-exercise-review',
  generationProcessed: 'gen-processed',
  generationFailed: 'gen-failed',
  generationStuckApproved: 'gen-stuck-approved',
};

const FIXED_DATE = new Date('2024-01-15T08:00:00.000Z');

export async function cleanupAdminData() {
  const generationIds = Object.values(e2eTestIds);

  await prisma.generationReview.deleteMany({
    where: { generationId: { in: generationIds } },
  });
  await prisma.searchResult.deleteMany({
    where: { generationId: { in: generationIds } },
  });
  await prisma.chapter.deleteMany({
    where: { generationId: { in: generationIds } },
  });
  await prisma.course.deleteMany({
    where: { generation: { id: { in: generationIds } } },
  });
  await prisma.course.deleteMany({
    where: { slug: 'e2e-dummy' },
  });
  await prisma.tutorialGeneration.deleteMany({
    where: { id: { in: generationIds } },
  });
  await prisma.tutorialGeneration.deleteMany({
    where: { id: { in: ['gen-approved-1', 'gen-rejected-1', 'gen-researching-1', 'gen-failed', 'gen-stuck-approved'] } },
  });
}

export async function seedAdminData() {
  // Create a dummy course to satisfy Chapter.courseId constraint
  const dummyCourse = await prisma.course.upsert({
    where: { slug: 'e2e-dummy' },
    update: {},
    create: { slug: 'e2e-dummy', title: 'E2E Dummy' },
  });

  // RESEARCH_REVIEW
  const genResearch = (await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationResearchReview,
      topic: 'React 前端开发实战课程',
      targetAudience: '前端初学者',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'RESEARCH_REVIEW',
      skillDescription: '掌握 React 开发',
      createdAt: FIXED_DATE,
      reviews: {
        create: {
          stage: 'RESEARCH_REVIEW',
          createdAt: FIXED_DATE,
          reviewData: {
            searchResults: [
              {
                title: 'React Official Documentation - Getting Started',
                url: 'https://react.dev',
                snippet: 'The official React documentation is the best place to start learning React...',
                isOfficial: true,
                domainScore: 92,
              },
              {
                title: 'MDN Web Docs - React Tutorial',
                url: 'https://developer.mozilla.org',
                snippet: 'A comprehensive guide to React fundamentals from Mozilla...',
                isOfficial: false,
                domainScore: 88,
              },
            ],
            totalFound: 12,
            selectedCount: 8,
            officialCount: 2,
          },
        },
      },
    },
    include: { reviews: true },
  })) as any;
  await prisma.tutorialGeneration.update({
    where: { id: genResearch.id },
    data: { currentReviewId: genResearch.reviews[0].id },
  });

  // OUTLINE_REVIEW
  const genOutline = (await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationOutlineReview,
      topic: 'React 前端开发实战课程',
      targetAudience: '前端初学者',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'OUTLINE_REVIEW',
      skillDescription: '系统学习 React',
      createdAt: FIXED_DATE,
      reviews: {
        create: {
          stage: 'OUTLINE_REVIEW',
          createdAt: FIXED_DATE,
          reviewData: {
            chapterCount: 8,
            chapters: [
              {
                order: 1,
                title: 'React 基础与 JSX',
                description: '介绍 React 核心概念、JSX 语法、组件化思想',
                estimatedReadTime: 45,
                keyPoints: ['JSX', '组件化'],
              },
              {
                order: 2,
                title: '组件与 Props',
                description: '深入理解组件复用、Props 传递与类型检查',
                estimatedReadTime: 50,
                keyPoints: ['Props', '复用'],
              },
              {
                order: 3,
                title: 'State 与生命周期',
                description: '掌握 useState、useEffect 及类组件生命周期',
                estimatedReadTime: 55,
                keyPoints: ['State', '生命周期'],
              },
              {
                order: 4,
                title: 'React Hooks 详解',
                description: '深入理解 useState、useEffect、useContext 等核心 Hooks',
                estimatedReadTime: 60,
                keyPoints: ['Hooks', 'useContext'],
              },
              {
                order: 5,
                title: '性能优化与最佳实践',
                description: '学习 React 性能优化技巧和工程化最佳实践',
                estimatedReadTime: 50,
                keyPoints: ['性能', '最佳实践'],
              },
              {
                order: 6,
                title: '组件测试与调试',
                description: '掌握 React 组件的单元测试、集成测试和调试技巧',
                estimatedReadTime: 55,
                keyPoints: ['Testing', 'Debugging'],
              },
              {
                order: 7,
                title: '路由与状态管理',
                description: '学习 React Router 和 Redux/Zustand 状态管理方案',
                estimatedReadTime: 60,
                keyPoints: ['Router', 'Redux'],
              },
              {
                order: 8,
                title: '服务端渲染与部署',
                description: '了解 Next.js SSR、SSG 及生产环境部署最佳实践',
                estimatedReadTime: 50,
                keyPoints: ['SSR', '部署'],
              },
            ],
          },
        },
      },
    },
    include: { reviews: true },
  })) as any;
  await prisma.tutorialGeneration.update({
    where: { id: genOutline.id },
    data: { currentReviewId: genOutline.reviews[0].id },
  });

  // CHAPTER_REVIEW
  const chapterContentLong = `# React Hooks 详解\n\n## 什么是 React Hooks\n\nHooks 是 React 16.8 引入的新特性，它允许你在不编写 class 的情况下使用 state 和其他 React 特性。\n\n### useState\n\nuseState 是最常用的 Hook，用于在函数组件中添加状态。\n\n\`\`\`jsx\nconst [count, setCount] = useState(0);\n\`\`\`\n\n### useEffect\n\nuseEffect 用于处理副作用，比如数据获取、订阅或手动修改 DOM。\n\n### 规则\n\n* 只在最顶层调用 Hook\n* 只在 React 函数中调用 Hook\n\n### 常见错误\n\n不要在循环、条件或嵌套函数中调用 Hook。这会导致 React 无法正确追踪 Hook 的调用顺序。`;
  const genChapter = (await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationChapterReview,
      topic: 'React 前端开发实战课程',
      targetAudience: '前端初学者',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'CHAPTER_REVIEW',
      skillDescription: '深入理解 React Hooks',
      createdAt: FIXED_DATE,
      chapters: {
        create: [
          {
            slug: 'hooks-intro',
            title: 'React 基础与 JSX',
            content: '介绍 React 核心概念',
            difficulty: 'medium',
            estimatedTime: 45,
            order: 1,
            courseId: dummyCourse.id,
          },
          {
            slug: 'components-props',
            title: '组件与 Props',
            content: '深入理解组件复用',
            difficulty: 'medium',
            estimatedTime: 50,
            order: 2,
            courseId: dummyCourse.id,
          },
          {
            slug: 'state-lifecycle',
            title: 'React Hooks 详解',
            content: chapterContentLong,
            difficulty: 'medium',
            estimatedTime: 55,
            order: 3,
            courseId: dummyCourse.id,
          },
          {
            slug: 'hooks-detail',
            title: 'React Hooks 详解',
            content: chapterContentLong,
            difficulty: 'hard',
            estimatedTime: 60,
            order: 4,
            courseId: dummyCourse.id,
          },
          {
            slug: 'performance',
            title: '性能优化与最佳实践',
            content: '学习性能优化技巧',
            difficulty: 'hard',
            estimatedTime: 50,
            order: 5,
            courseId: dummyCourse.id,
          },
          {
            slug: 'testing-debugging',
            title: '组件测试与调试',
            content: '掌握 React 组件的单元测试和调试技巧',
            difficulty: 'medium',
            estimatedTime: 55,
            order: 6,
            courseId: dummyCourse.id,
          },
          {
            slug: 'router-state',
            title: '路由与状态管理',
            content: '学习 React Router 和 Redux 状态管理',
            difficulty: 'hard',
            estimatedTime: 60,
            order: 7,
            courseId: dummyCourse.id,
          },
          {
            slug: 'ssr-deployment',
            title: '服务端渲染与部署',
            content: '了解 Next.js SSR 及生产环境部署',
            difficulty: 'hard',
            estimatedTime: 50,
            order: 8,
            courseId: dummyCourse.id,
          },
        ],
      },
      reviews: {
        create: {
          stage: 'CHAPTER_REVIEW',
          createdAt: FIXED_DATE,
          reviewData: {
            chapterIndex: 2,
            chapterId: 'placeholder',
            chapterTitle: 'React Hooks 详解',
            chapterContent: chapterContentLong,
          },
        },
      },
    },
    include: { reviews: true, chapters: true },
  })) as any;
  const chapterReview = genChapter.reviews[0];
  const targetChapter = genChapter.chapters.find((c: any) => c.order === 3) || genChapter.chapters[2];
  await prisma.generationReview.update({
    where: { id: chapterReview.id },
    data: {
      reviewData: {
        chapterIndex: 2,
        chapterId: targetChapter.id,
        chapterTitle: 'React Hooks 详解',
        chapterContent: chapterContentLong,
      },
    },
  });
  await prisma.tutorialGeneration.update({
    where: { id: genChapter.id },
    data: { currentReviewId: chapterReview.id },
  });

  // EXERCISE_REVIEW
  const genExercise = (await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationExerciseReview,
      topic: 'React 前端开发实战课程',
      targetAudience: '前端初学者',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'EXERCISE_REVIEW',
      skillDescription: '通过练习巩固 React 知识',
      createdAt: FIXED_DATE,
      reviews: {
        create: {
          stage: 'EXERCISE_REVIEW',
          createdAt: FIXED_DATE,
          reviewData: {
            exercises: [
              {
                id: 'ex-1',
                question: 'useState 的作用是什么？',
                type: 'single_choice',
                options: ['管理组件状态', '处理副作用', '优化性能', '路由跳转'],
                answer: 'A',
                explanation: 'useState 用于在函数组件中添加状态。',
                difficulty: 'easy',
              },
              {
                id: 'ex-2',
                question: '以下哪个是 useEffect 的正确用法？',
                type: 'single_choice',
                options: ['useEffect(fn)', 'useEffect(fn, [])', 'useEffect([])', '以上都是'],
                answer: 'B',
                explanation: 'useEffect 接受一个函数和依赖数组。',
                difficulty: 'easy',
              },
              {
                id: 'ex-3',
                question: 'useCallback 的主要用途是什么？',
                type: 'single_choice',
                options: ['缓存函数引用', '缓存计算结果', '管理全局状态', '处理异步请求'],
                answer: 'A',
                explanation: 'useCallback 用于缓存函数引用，避免不必要的重渲染。',
                difficulty: 'easy',
              },
              {
                id: 'ex-4',
                question: 'React Context 适用于什么场景？',
                type: 'single_choice',
                options: ['跨层级数据传递', '局部状态管理', '路由跳转', '性能优化'],
                answer: 'A',
                explanation: 'Context 适合跨层级共享数据。',
                difficulty: 'easy',
              },
              {
                id: 'ex-5',
                question: '以下哪个 Hook 用于处理副作用？',
                type: 'single_choice',
                options: ['useEffect', 'useState', 'useMemo', 'useRef'],
                answer: 'A',
                explanation: 'useEffect 用于处理副作用。',
                difficulty: 'easy',
              },
              {
                id: 'ex-6',
                question: 'useMemo 的主要作用是什么？',
                type: 'single_choice',
                options: ['缓存计算结果', '缓存函数引用', '管理组件状态', '处理副作用'],
                answer: 'A',
                explanation: 'useMemo 用于缓存计算结果，避免重复计算。',
                difficulty: 'easy',
              },
              {
                id: 'ex-7',
                question: 'React 中如何传递数据给子组件？',
                type: 'single_choice',
                options: ['通过 Props', '通过 State', '通过 Context', '通过 Ref'],
                answer: 'A',
                explanation: 'Props 是 React 中父组件向子组件传递数据的方式。',
                difficulty: 'easy',
              },
              {
                id: 'ex-8',
                question: 'JSX 是什么？',
                type: 'single_choice',
                options: ['JavaScript 的语法扩展', '一种新型的 HTML', 'CSS 预处理器', 'JavaScript 框架'],
                answer: 'A',
                explanation: 'JSX 是 JavaScript 的语法扩展，允许在 JS 中编写类似 HTML 的结构。',
                difficulty: 'easy',
              },
              {
                id: 'ex-9',
                question: '在 React 中，表单输入框的值应该通过什么控制？',
                type: 'single_choice',
                options: ['受控组件', '非受控组件', 'Ref', 'Context'],
                answer: 'A',
                explanation: '受控组件通过 state 和 onChange 事件控制表单输入的值。',
                difficulty: 'easy',
              },
              {
                id: 'ex-10',
                question: '以下哪个生命周期方法在组件挂载后执行？',
                type: 'single_choice',
                options: ['componentDidMount', 'componentWillUnmount', 'shouldComponentUpdate', 'render'],
                answer: 'A',
                explanation: 'componentDidMount 在组件挂载到 DOM 后执行。',
                difficulty: 'easy',
              },
              {
                id: 'ex-11',
                question: 'React 中 key 属性的作用是什么？',
                type: 'single_choice',
                options: ['帮助 React 识别列表项', '控制组件样式', '定义组件名称', '传递额外数据'],
                answer: 'A',
                explanation: 'key 帮助 React 识别哪些元素改变了，从而优化 diff 算法。',
                difficulty: 'easy',
              },
              {
                id: 'ex-12',
                question: '以下哪个不是 React Hooks 的使用规则？',
                type: 'single_choice',
                options: ['可以在条件语句中调用 Hook', '只在最顶层调用 Hook', '只在 React 函数中调用 Hook', '不要在一个 effect 中调用过多 Hook'],
                answer: 'A',
                explanation: 'Hook 不能在条件语句、循环或嵌套函数中调用。',
                difficulty: 'easy',
              },
            ],
          },
        },
      },
    },
    include: { reviews: true },
  })) as any;
  await prisma.tutorialGeneration.update({
    where: { id: genExercise.id },
    data: { currentReviewId: genExercise.reviews[0].id },
  });

  // PROCESSED (APPROVED)
  const genProcessed = (await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationProcessed,
      topic: 'React 前端开发实战课程',
      targetAudience: '前端初学者',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'RESEARCH_REVIEW',
      skillDescription: '测试已处理状态',
      createdAt: FIXED_DATE,
      reviews: {
        create: {
          stage: 'RESEARCH_REVIEW',
          action: 'APPROVE',
          comment: '质量不错',
          reviewedBy: 'admin',
          reviewedAt: FIXED_DATE,
          createdAt: FIXED_DATE,
          reviewData: { totalFound: 5 },
        },
      },
    },
    include: { reviews: true },
  })) as any;
  await prisma.tutorialGeneration.update({
    where: { id: genProcessed.id },
    data: { currentReviewId: genProcessed.reviews[0].id },
  });

  // FAILED generation
  await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationFailed,
      topic: 'Failed Course',
      targetAudience: 'testers',
      status: 'FAILED',
      skillDescription: 'test',
      createdAt: FIXED_DATE,
      errorMessage: 'Worker timeout',
    },
  });

  // Stuck APPROVED review (RESEARCH_REVIEW approved but generation still PENDING_REVIEW)
  const genStuck = (await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationStuckApproved,
      topic: 'Stuck Approved Course',
      targetAudience: 'testers',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'RESEARCH_REVIEW',
      skillDescription: 'test',
      createdAt: FIXED_DATE,
      reviews: {
        create: {
          stage: 'RESEARCH_REVIEW',
          action: 'APPROVE',
          comment: 'Looks good',
          reviewedBy: 'admin',
          reviewedAt: FIXED_DATE,
          createdAt: FIXED_DATE,
          reviewData: { totalFound: 3 },
        },
      },
    },
    include: { reviews: true },
  })) as any;
  await prisma.tutorialGeneration.update({
    where: { id: genStuck.id },
    data: { currentReviewId: genStuck.reviews[0].id },
  });

  // Additional generations for dashboard stats
  await prisma.tutorialGeneration.createMany({
    data: [
      { id: 'gen-approved-1', topic: 'React 前端开发实战课程', targetAudience: '前端初学者', status: 'APPROVED', estimatedDuration: '12 小时', createdAt: FIXED_DATE },
      { id: 'gen-rejected-1', topic: 'React 前端开发实战课程', targetAudience: '前端初学者', status: 'REJECTED', rejectionReason: '大纲结构与目标受众不匹配，请重新创建并补充更详细的受众描述', createdAt: FIXED_DATE },
      { id: 'gen-researching-1', topic: 'React 前端开发实战课程', targetAudience: '前端初学者', status: 'RESEARCHING', createdAt: FIXED_DATE },
    ],
    skipDuplicates: true,
  });
}
