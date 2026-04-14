export function createGeneration(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'gen-e2e-1',
    topic: 'React 前端开发实战课程',
    targetAudience: '前端初学者',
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

export function createClarificationQuestion(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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

export function createSearchResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'React Official Documentation - Getting Started',
    url: 'https://react.dev',
    snippet: 'The official React documentation is the best place to start learning React...',
    isOfficial: true,
    domainScore: 92,
    sourceType: 'OFFICIAL',
    matchedSource: 'react.dev',
    ...overrides,
  };
}

export function createScheme(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'scheme-1',
    title: 'React 入门到实战',
    description: '适合前端初学者的 React 系统教程',
    targetAudience: 'developers',
    learningObjectives: ['掌握 JSX', '理解 Hooks', '能写组件'],
    estimatedDuration: '4 周',
    prerequisites: ['HTML/CSS 基础', 'JavaScript 基础'],
    searchKeywords: ['React', 'Hooks', 'JSX'],
    ...overrides,
  };
}

export function createChapter(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ch-1',
    order: 1,
    title: 'React 简介',
    aiGenerationStatus: 'READY',
    revisionCount: 0,
    ...overrides,
  };
}

export function createReviewData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    searchResults: [createSearchResult()],
    totalFound: 10,
    selectedCount: 5,
    officialCount: 2,
    ...overrides,
  };
}
