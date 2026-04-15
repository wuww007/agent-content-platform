export function createGeneration(overrides: Partial<any> = {}): any {
  return {
    id: 'gen-1',
    topic: 'React 前端开发',
    targetAudience: 'developers',
    status: 'RESEARCHING',
    createdAt: '2024-01-15T08:00:00.000Z',
    courseId: null,
    chapterCount: 5,
    currentReviewStage: null,
    readyChapterCount: 0,
    totalChapterCount: 5,
    isCourseGenerating: false,
    chapters: [],
    skillDescription: '掌握 React 开发',
    pendingReview: null,
    clarificationQuestions: null,
    clarificationAnswers: null,
    proposedSchemes: null,
    ...overrides,
  };
}

export function createReview(overrides: Partial<any> = {}): any {
  return {
    id: 'rev-1',
    stage: 'CHAPTER_REVIEW',
    reviewData: {
      chapterIndex: 0,
      chapterId: 'ch-1',
      chapterTitle: '第一章：入门',
      chapterContent: '# 简介\n\n这是第一章内容。',
    },
    action: null,
    comment: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '2024-01-15T08:00:00.000Z',
    generation: {
      id: 'gen-1',
      topic: 'React 前端开发',
      targetAudience: '前端初学者',
      status: 'PENDING_REVIEW',
      chapters: [
        { id: 'ch-1', order: 1, title: '第一章：入门', content: '# 简介', description: '介绍', estimatedTime: 10 },
      ],
    },
    ...overrides,
  };
}

export function createClarificationQuestion(overrides: Partial<any> = {}): any {
  return {
    id: 'q1',
    text: '你是否有 React 基础？',
    type: 'single_choice',
    options: [
      { value: 'yes', label: '有' },
      { value: 'no', label: '没有' },
    ],
    ...overrides,
  };
}
