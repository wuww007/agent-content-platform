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
