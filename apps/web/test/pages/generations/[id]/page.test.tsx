import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '../../../utils/render-page';
import { setStatusResponse, setStatusResponseQueue } from '../../../mocks/handlers';
import { setMockParams, resetNavigationMocks } from '../../../mocks/navigation';
import { createGeneration, createClarificationQuestion } from '../../../mocks/factories';
import GenerationDetailPage from '../../../../app/generations/[id]/page';

describe('GenerationDetail Page', () => {
  const originalConfirm = global.confirm;

  beforeEach(() => {
    resetNavigationMocks();
    setMockParams({ id: 'gen-1' });
    global.confirm = vi.fn(() => true);
  });

  afterEach(() => {
    global.confirm = originalConfirm;
  });

  it('shows completed state for APPROVED', async () => {
    setStatusResponse(createGeneration({ status: 'APPROVED' }));
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('课程生成完成')).toBeInTheDocument();
      expect(screen.getByText('查看完整课程')).toBeInTheDocument();
    });
  });

  it('shows rejected state', async () => {
    setStatusResponse(createGeneration({ status: 'REJECTED' }));
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('课程生成已被拒绝')).toBeInTheDocument();
    });
  });

  it('shows failed state with retry and delete actions', async () => {
    setStatusResponse(createGeneration({ status: 'FAILED' }));
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('课程生成失败')).toBeInTheDocument();
      expect(screen.getByText('重试生成')).toBeInTheDocument();
      expect(screen.getByText('删除任务')).toBeInTheDocument();
    });
  });

  it('shows clarification questions and allows skip/submit', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
        clarificationQuestions: [createClarificationQuestion()],
      })
    );
    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '需求澄清' })).toBeInTheDocument();
      expect(screen.getByText('你是否有 React 基础？')).toBeInTheDocument();
    });

    await user.click(screen.getByText('跳过'));
    await waitFor(() => {
      expect(screen.getByText('已跳过澄清')).toBeInTheDocument();
    });
  });

  it('shows loading state immediately after submitting clarification answers', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
        clarificationQuestions: [createClarificationQuestion()],
      })
    );
    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('你是否有 React 基础？')).toBeInTheDocument();
    });

    await user.click(screen.getByText('有'));
    await user.click(screen.getByText('提交回答'));
    await waitFor(() => {
      expect(screen.getByText('AI 正在根据您的回答生成教程方案，请稍候...')).toBeInTheDocument();
    });
  });

  it('infers processing state from server data when clarification answers exist but schemes are not ready', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
        clarificationQuestions: [createClarificationQuestion()],
        clarificationAnswers: { q1: 'yes' },
      })
    );
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('AI 正在根据您的回答生成教程方案，请稍候...')).toBeInTheDocument();
    });
  });

  it('shows loading state immediately after skipping clarification', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
        clarificationQuestions: [createClarificationQuestion()],
      })
    );
    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('你是否有 React 基础？')).toBeInTheDocument();
    });

    await user.click(screen.getByText('跳过'));
    await waitFor(() => {
      expect(screen.getByText('AI 正在根据您的回答生成教程方案，请稍候...')).toBeInTheDocument();
    });
  });

  it('exits loading state when server advances to schemes', async () => {
    setStatusResponseQueue([
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
        clarificationQuestions: [createClarificationQuestion()],
        clarificationAnswers: { q1: 'yes' },
      }),
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
        pendingReview: {
          id: 'rev-1',
          stage: 'REQUIREMENT_CLARIFICATION',
          reviewData: {
            type: 'schemes',
            schemes: [
              {
                id: 'scheme-1',
                title: '基础方案',
                description: '适合初学者',
                targetAudience: '初学者',
                learningObjectives: ['掌握基础'],
                estimatedDuration: '2小时',
                prerequisites: [],
                searchKeywords: [],
              },
            ],
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      }),
    ]);
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('AI 正在根据您的回答生成教程方案，请稍候...')).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByText('请选择一个最符合您需求的教程方案')).toBeInTheDocument();
    });
  });

  it('shows loading state immediately after selecting a scheme', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'REQUIREMENT_CLARIFICATION',
        pendingReview: {
          id: 'rev-1',
          stage: 'REQUIREMENT_CLARIFICATION',
          reviewData: {
            type: 'schemes',
            schemes: [
              {
                id: 'scheme-1',
                title: '基础方案',
                description: '适合初学者',
                targetAudience: '初学者',
                learningObjectives: ['掌握基础'],
                estimatedDuration: '2小时',
                prerequisites: [],
                searchKeywords: ['React', '前端'],
              },
            ],
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('请选择一个最符合您需求的教程方案')).toBeInTheDocument();
    });

    // Select the scheme by clicking on the radio input
    await user.click(screen.getByRole('radio'));
    // Click confirm selection
    await user.click(screen.getByRole('button', { name: '确认选择' }));
    // Should show loading state
    await waitFor(() => {
      expect(screen.getByText('AI 正在根据您的回答生成教程方案，请稍候...')).toBeInTheDocument();
    });
  });

  // This test verifies the loading state appears immediately after scheme selection
  // Note: The transition out of loading state depends on backend processing,
  // which is tested in integration tests rather than unit tests

  it('shows outline review with chapters and review actions', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'OUTLINE_REVIEW',
        pendingReview: {
          id: 'rev-1',
          stage: 'OUTLINE_REVIEW',
          reviewData: {
            chapters: [
              { order: 1, title: '第一章', description: '介绍', estimatedReadTime: 10 },
            ],
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('AI 已生成课程大纲，请等待管理员审核')).toBeInTheDocument();
      expect(screen.getByText('第 1 章：第一章')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '重新生成' })).toBeInTheDocument();
    });
  });

  it('shows research review with search results and review actions', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'RESEARCH_REVIEW',
        pendingReview: {
          id: 'rev-2',
          stage: 'RESEARCH_REVIEW',
          reviewData: {
            searchResults: [
              { title: 'React Docs', url: 'https://react.dev', snippet: 'Official docs', isOfficial: true, domainScore: 95, sourceType: 'official' },
            ],
            totalFound: 1,
            selectedCount: 1,
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('AI 已检索到以下参考资料，请等待管理员审核')).toBeInTheDocument();
      expect(screen.getByText('React Docs')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument();
    });
  });

  it('shows chapter review with content and review actions', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'CHAPTER_REVIEW',
        currentChapterIndex: 0,
        totalChapterCount: 5,
        pendingReview: {
          id: 'rev-4',
          stage: 'CHAPTER_REVIEW',
          reviewData: {
            chapterIndex: 0,
            chapterTitle: '第一章：入门',
            chapterContent: '# 简介\n\n这是第一章内容。',
            sections: [
              {
                id: 'sec-1',
                order: 0,
                title: '第一节',
                keyPoints: ['要点1'],
                status: 'COMPLETED',
                targetLength: 500,
                content: '第一节内容',
              },
            ],
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('审核操作')).toBeInTheDocument();
      expect(screen.getByText('第一章：入门')).toBeInTheDocument();
      expect(screen.getByText('全部通过')).toBeInTheDocument();
      expect(screen.getByText('重新生成章节')).toBeInTheDocument();
      expect(screen.getByText('小节内容')).toBeInTheDocument();
    });
  });

  it('renders code blocks with proper styling in section content preview', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'CHAPTER_REVIEW',
        currentChapterIndex: 0,
        totalChapterCount: 5,
        pendingReview: {
          id: 'rev-4',
          stage: 'CHAPTER_REVIEW',
          reviewData: {
            chapterIndex: 0,
            chapterTitle: '第一章：入门',
            chapterContent: '# 简介',
            sections: [
              {
                id: 'sec-1',
                order: 0,
                title: '第一节',
                keyPoints: ['要点1'],
                status: 'COMPLETED',
                targetLength: 500,
                content: '这是示例代码：\n```javascript\nconsole.log("Hello World");\n```\n和一个行内代码 `const x = 1`',
              },
            ],
          },
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('第一节')).toBeInTheDocument();
    });

    // Click to expand the section
    await user.click(screen.getByText('第一节'));
    await waitFor(() => {
      expect(screen.getByText('内容预览')).toBeInTheDocument();
    });

    // Code blocks should be rendered with styled pre/code elements
    const codeBlocks = document.querySelectorAll('pre.bg-gray-800');
    expect(codeBlocks.length).toBeGreaterThan(0);
    // Inline code should be rendered with styled code element
    const inlineCode = document.querySelectorAll('code.bg-gray-200');
    expect(inlineCode.length).toBeGreaterThan(0);
  });

  it('shows exercise review with admin link', async () => {
    setStatusResponse(
      createGeneration({
        status: 'PENDING_REVIEW',
        currentReviewStage: 'EXERCISE_REVIEW',
        pendingReview: {
          id: 'rev-3',
          stage: 'EXERCISE_REVIEW',
          reviewData: {},
          createdAt: '2024-01-15T08:00:00.000Z',
        },
      })
    );
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText(/审核管理页面/)).toBeInTheDocument();
      const link = screen.getByRole('link', { name: /审核管理页面/ });
      expect(link).toHaveAttribute('href', '/admin/reviews/rev-3');
      expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拒绝' })).toBeInTheDocument();
    });
  });

  it('shows failed state with clickable retry and delete buttons when course is not generating', async () => {
    setStatusResponse(
      createGeneration({
        status: 'FAILED',
        isCourseGenerating: false,
        errorMessage: 'LLM API timeout',
      })
    );
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('课程生成失败')).toBeInTheDocument();
      expect(screen.getByText('错误信息：LLM API timeout')).toBeInTheDocument();
    });

    const retryBtn = screen.getByTestId('failed-retry-btn');
    const deleteBtn = screen.getByTestId('failed-delete-btn');
    expect(retryBtn).not.toBeDisabled();
    expect(deleteBtn).not.toBeDisabled();
  });

  it('shows failed state with disabled buttons when course is still generating', async () => {
    setStatusResponse(
      createGeneration({
        status: 'FAILED',
        isCourseGenerating: true,
        errorMessage: 'Worker crashed',
      })
    );
    render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('课程生成失败')).toBeInTheDocument();
    });

    const retryBtn = screen.getByTestId('failed-retry-btn');
    const deleteBtn = screen.getByTestId('failed-delete-btn');
    expect(retryBtn).toBeDisabled();
    expect(deleteBtn).toBeDisabled();
  });

  it('retry from RESEARCHING when research not approved', async () => {
    global.confirm = vi.fn(() => true);
    setStatusResponse(
      createGeneration({
        status: 'FAILED',
        isCourseGenerating: false,
        researchApproved: false,
      })
    );

    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByTestId('failed-retry-btn')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('failed-retry-btn'));

    expect(global.confirm).toHaveBeenCalledWith(
      expect.stringContaining('从研究开始（全新生成）')
    );
  });

  it('retry from PLANNING when research approved but outline not', async () => {
    global.confirm = vi.fn(() => true);
    setStatusResponse(
      createGeneration({
        status: 'FAILED',
        isCourseGenerating: false,
        researchApproved: true,
        outlineApproved: false,
      })
    );

    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByTestId('failed-retry-btn')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('failed-retry-btn'));

    expect(global.confirm).toHaveBeenCalledWith(
      expect.stringContaining('从规划开始（跳过研究）')
    );
  });

  it('retry from WRITING with chapter number when outline approved', async () => {
    global.confirm = vi.fn(() => true);
    setStatusResponse(
      createGeneration({
        status: 'FAILED',
        isCourseGenerating: false,
        researchApproved: true,
        outlineApproved: true,
        chaptersApproved: false,
        currentChapterIndex: 2,
      })
    );

    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByTestId('failed-retry-btn')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('failed-retry-btn'));

    expect(global.confirm).toHaveBeenCalledWith(
      expect.stringContaining('写作阶段（第 3 章）')
    );
  });

  it('retry from VALIDATING when all chapters approved', async () => {
    global.confirm = vi.fn(() => true);
    setStatusResponse(
      createGeneration({
        status: 'FAILED',
        isCourseGenerating: false,
        researchApproved: true,
        outlineApproved: true,
        chaptersApproved: true,
        exercisesApproved: true,
      })
    );

    const { user } = render(<GenerationDetailPage />);
    await waitFor(() => {
      expect(screen.getByTestId('failed-retry-btn')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('failed-retry-btn'));

    expect(global.confirm).toHaveBeenCalledWith(
      expect.stringContaining('从验证开始（跳过写作）')
    );
  });
});
