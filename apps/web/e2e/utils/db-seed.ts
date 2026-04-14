import { prisma } from '@agent/shared/db';

export const e2eTestIds = {
  generationResearchReview: 'gen-research-review',
  generationOutlineReview: 'gen-outline-review',
  generationChapterReview: 'gen-chapter-review',
  generationExerciseReview: 'gen-exercise-review',
  generationProcessed: 'gen-processed',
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
    where: { id: { in: ['gen-approved-1', 'gen-rejected-1', 'gen-researching-1'] } },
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
      topic: 'React 前端开发',
      targetAudience: 'developers',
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
                title: 'React 官方文档',
                url: 'https://react.dev',
                snippet: 'React 是一个用于构建用户界面的 JavaScript 库',
                isOfficial: true,
                domainScore: 95,
              },
            ],
            totalFound: 10,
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
      topic: 'React 入门到实战',
      targetAudience: '初学者',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'OUTLINE_REVIEW',
      skillDescription: '系统学习 React',
      createdAt: FIXED_DATE,
      reviews: {
        create: {
          stage: 'OUTLINE_REVIEW',
          createdAt: FIXED_DATE,
          reviewData: {
            chapterCount: 3,
            chapters: [
              {
                order: 1,
                title: 'React 简介',
                description: '了解 React 的历史和基本概念',
                estimatedReadTime: 15,
                keyPoints: ['组件化', '声明式 UI'],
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
  const genChapter = (await prisma.tutorialGeneration.create({
    data: {
      id: e2eTestIds.generationChapterReview,
      topic: 'Hooks 详解',
      targetAudience: '中级开发者',
      status: 'PENDING_REVIEW',
      currentReviewStage: 'CHAPTER_REVIEW',
      skillDescription: '深入理解 React Hooks',
      createdAt: FIXED_DATE,
      chapters: {
        create: [
          {
            slug: 'hooks-intro',
            title: 'Hooks 简介',
            content: 'Hooks 是 React 16.8 引入的新特性',
            difficulty: 'medium',
            estimatedTime: 20,
            order: 1,
            courseId: dummyCourse.id,
          },
        ],
      },
      reviews: {
        create: {
          stage: 'CHAPTER_REVIEW',
          createdAt: FIXED_DATE,
          reviewData: {
            chapterIndex: 0,
            chapterId: 'placeholder',
            chapterTitle: 'Hooks 简介',
            chapterContent: '# Hooks 简介\n\nHooks 让函数组件也能使用状态。',
          },
        },
      },
    },
    include: { reviews: true, chapters: true },
  })) as any;
  const chapterReview = genChapter.reviews[0];
  const createdChapter = genChapter.chapters[0];
  await prisma.generationReview.update({
    where: { id: chapterReview.id },
    data: {
      reviewData: {
        chapterIndex: 0,
        chapterId: createdChapter.id,
        chapterTitle: 'Hooks 简介',
        chapterContent: '# Hooks 简介\n\nHooks 让函数组件也能使用状态。',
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
      topic: 'React 练习课',
      targetAudience: '开发者',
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
                options: ['管理状态', '处理副作用', '发起请求'],
                answer: 'A',
                explanation: 'useState 用于在函数组件中添加状态。',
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
      topic: '已处理课程',
      targetAudience: '开发者',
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

  // Additional generations for dashboard stats
  await prisma.tutorialGeneration.createMany({
    data: [
      { id: 'gen-approved-1', topic: 'Approved Course', targetAudience: 'devs', status: 'APPROVED', createdAt: FIXED_DATE },
      { id: 'gen-rejected-1', topic: 'Rejected Course', targetAudience: 'devs', status: 'REJECTED', createdAt: FIXED_DATE },
      { id: 'gen-researching-1', topic: 'Researching Course', targetAudience: 'devs', status: 'RESEARCHING', createdAt: FIXED_DATE },
    ],
    skipDuplicates: true,
  });
}
