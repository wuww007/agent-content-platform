import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  writerNode,
  shouldContinueWriting,
  generateSectionsOutline,
  expandSection,
  mergeSections,
  extractContentFromTruncatedOutput,
} from '../../../src/agents/nodes/writer.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import {
  GenerationStatus,
  ReviewStage,
  ChapterAIGenerationStatus,
  SectionStatus,
} from '@prisma/client';
import { TutorialGenState, WritingPhase } from '../../../src/agents/state.js';

const mockResponses = vi.hoisted(() => ({
  sectionContent: {
    content: 'This is detailed section content about the topic. ' +
      'It covers all the key points in detail with examples and explanations. '.repeat(20),
  },
  sectionContinuation: {
    content: 'This is the continuation content that completes the truncated section. '.repeat(15),
  },
})) as { sectionContent: any; sectionContinuation: any };

const mockOutlineInvoke = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    sections: [
      { id: 'sec-1', title: 'Introduction', keyPoints: ['Overview', 'Setup'], targetLength: 500 },
      { id: 'sec-2', title: 'Core Concepts', keyPoints: ['Basics', 'Examples'], targetLength: 800 },
      { id: 'sec-3', title: 'Advanced Topics', keyPoints: ['Deep Dive', 'Best Practices'], targetLength: 600 },
    ],
  })
);

// Mock dependencies - sections must have at least 3 per schema
vi.mock('../../../src/core/llm-tools.js', () => ({
  createChapterLLM: vi.fn().mockReturnValue({ invoke: vi.fn() }),
  createGLMSectionsOutlineLLM: vi.fn().mockReturnValue({
    invoke: mockOutlineInvoke,
  }),
  createSectionContentLLM: vi.fn().mockReturnValue({
    invoke: vi.fn().mockImplementation(() => {
      if (mockResponses.sectionContent instanceof Error) {
        return Promise.reject(mockResponses.sectionContent);
      }
      return Promise.resolve(mockResponses.sectionContent);
    }),
  }),
  createSectionContinuationLLM: vi.fn().mockReturnValue({
    invoke: vi.fn().mockImplementation(() => {
      if (mockResponses.sectionContinuation instanceof Error) {
        return Promise.reject(mockResponses.sectionContinuation);
      }
      return Promise.resolve(mockResponses.sectionContinuation);
    }),
  }),
}));

// Mock schemas to bypass validation in tests
vi.mock('../../../src/agents/schemas/index.js', () => ({
  chapterSectionsOutlineSchema: {
    safeParse: vi.fn((data) => ({ success: true, data })),
  },
  sectionContentSchema: {
    safeParse: vi.fn((data) => ({ success: true, data })),
  },
}));

vi.mock('../../../src/agents/tools/context7-docs.js', () => ({
  queryContext7Docs: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../../src/config/official-sources.js', () => ({
  calculateRelevance: vi.fn().mockReturnValue(0.8),
  selectDiverseResults: vi.fn().mockImplementation((results) => results),
}));

vi.mock('../../../src/agents/nodes/human-review.js', () => ({
  createChapterReview: vi.fn().mockResolvedValue({ id: 'review-123' }),
}));

describe('writerNode', () => {
  const mockGenerationId = 'gen-123';
  const mockChapterId = 'chapter-456';

  const baseState: TutorialGenState = {
    generationId: mockGenerationId,
    topic: 'React Tutorial',
    targetAudience: 'beginner',
    currentChapterIndex: 0,
    status: GenerationStatus.WRITING,
    revisionAttempts: {},
  };

  const mockChapters = [
    {
      id: mockChapterId,
      order: 1,
      title: 'Chapter 1',
      content: '',
      keyPoints: ['point1', 'point2'],
      outlineDescription: 'Description',
      generationId: mockGenerationId,
    },
  ];

  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    prismaMock.chapter.updateMany.mockResolvedValue({ count: 0 } as any);
  });

  describe('shouldContinueWriting', () => {
    it('status=PLANNING 时应返回 plan', () => {
      const state = { ...baseState, status: GenerationStatus.PLANNING };
      expect(shouldContinueWriting(state)).toBe('plan');
    });

    it('status=PENDING_REVIEW 时应返回 humanReview', () => {
      const state = { ...baseState, status: GenerationStatus.PENDING_REVIEW };
      expect(shouldContinueWriting(state)).toBe('humanReview');
    });

    it('status=VALIDATING 时应返回 validate', () => {
      const state = { ...baseState, status: GenerationStatus.VALIDATING };
      expect(shouldContinueWriting(state)).toBe('validate');
    });

    it('writingPhase=outline 时应返回 outline', () => {
      const state = { ...baseState, writingPhase: 'outline' as WritingPhase };
      expect(shouldContinueWriting(state)).toBe('outline');
    });

    it('writingPhase=expanding 时应返回 expanding', () => {
      const state = { ...baseState, writingPhase: 'expanding' as WritingPhase };
      expect(shouldContinueWriting(state)).toBe('expanding');
    });

    it('writingPhase=merging 时应返回 merging', () => {
      const state = { ...baseState, writingPhase: 'merging' as WritingPhase };
      expect(shouldContinueWriting(state)).toBe('merging');
    });

    it('writingPhase=validatingChapter 时应返回 validatingChapter', () => {
      const state = { ...baseState, writingPhase: 'validatingChapter' as WritingPhase };
      expect(shouldContinueWriting(state)).toBe('validatingChapter');
    });
  });

  describe('writerNode 路由', () => {
    beforeEach(() => {
      prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
      prismaMock.section.findMany.mockResolvedValue([]);
    });

    it('PENDING_REVIEW/OUTLINE_REVIEW 进入时应先过渡为 WRITING', async () => {
      prismaMock.tutorialGeneration.update.mockResolvedValue({ id: mockGenerationId } as any);
      prismaMock.section.findMany.mockResolvedValue([]);
      prismaMock.section.createMany.mockResolvedValue({ count: 3 } as any);
      prismaMock.searchResult.findMany.mockResolvedValue([]);

      const state = {
        ...baseState,
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.OUTLINE_REVIEW,
      };

      await writerNode(state as any);

      expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
        where: { id: mockGenerationId },
        data: {
          status: GenerationStatus.WRITING,
          currentReviewStage: null,
          currentReviewId: null,
        },
      });
    });

    it('无章节时应回退到 PLANNING 状态', async () => {
      prismaMock.chapter.findMany.mockResolvedValue([]);

      const result = await writerNode(baseState);

      expect(result.status).toBe(GenerationStatus.PLANNING);
      expect(result.outlineApproved).toBe(false);
      expect(result.chaptersApproved).toBe(false);
      expect(result.writingPhase).toBeUndefined();
      expect(result.currentSectionIndex).toBeUndefined();
      expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
        where: { id: mockGenerationId },
        data: {
          status: GenerationStatus.PLANNING,
          currentReviewStage: null,
          currentReviewId: null,
          outlineApproved: false,
          chaptersApproved: false,
        },
      });
    });

    it('所有章节完成时应返回 VALIDATING 状态', async () => {
      prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);

      const state = { ...baseState, currentChapterIndex: 1 };
      const result = await writerNode(state);

      expect(result.status).toBe(GenerationStatus.VALIDATING);
    });

    it('章节已就绪时应跳过并进入下一章', async () => {
      prismaMock.chapter.findMany.mockResolvedValue([
        { ...mockChapters[0], content: 'Already has content', aiGenerationStatus: ChapterAIGenerationStatus.READY },
      ] as any);

      const result = await writerNode(baseState);

      expect(result.currentChapterIndex).toBe(1);
      expect(result.status).toBe(GenerationStatus.VALIDATING);
    });

    it('无 writingPhase 时应开始生成 sections 大纲', async () => {
      prismaMock.section.findMany.mockResolvedValue([]);
      prismaMock.section.createMany.mockResolvedValue({ count: 3 } as any);
      prismaMock.searchResult.findMany.mockResolvedValue([]);

      const result = await writerNode(baseState);

      expect(result.writingPhase).toBe('expanding');
      expect(result.currentSectionIndex).toBe(0);
    });

    it('恢复时应清理非当前章节的 GENERATING 状态', async () => {
      prismaMock.chapter.findMany.mockResolvedValue([
        { id: 'ch-1', order: 0, aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
        { id: 'ch-2', order: 1, aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
      ] as any);
      prismaMock.section.findMany.mockResolvedValue([]);
      prismaMock.section.createMany.mockResolvedValue({ count: 3 } as any);
      prismaMock.searchResult.findMany.mockResolvedValue([]);
      prismaMock.chapter.updateMany.mockResolvedValue({ count: 1 } as any);

      const state = { ...baseState, currentChapterIndex: 1 };
      await writerNode(state);

      expect(prismaMock.chapter.updateMany).toHaveBeenCalledWith({
        where: {
          generationId: mockGenerationId,
          id: { not: 'ch-2' },
          aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
        },
        data: { aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE },
      });
    });

    it('当前章节的 GENERATING 状态不应被清理', async () => {
      prismaMock.chapter.findMany.mockResolvedValue([
        { id: 'ch-1', order: 0, aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
      ] as any);
      prismaMock.section.findMany.mockResolvedValue([]);
      prismaMock.section.createMany.mockResolvedValue({ count: 2 } as any);
      prismaMock.searchResult.findMany.mockResolvedValue([]);

      const state = { ...baseState, currentChapterIndex: 0 };
      await writerNode(state);

      expect(prismaMock.chapter.updateMany).toHaveBeenCalledWith({
        where: {
          generationId: mockGenerationId,
          id: { not: 'ch-1' },
          aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
        },
        data: { aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE },
      });
    });

    it('updateMany 失败时不应中断写作流程', async () => {
      prismaMock.chapter.findMany.mockResolvedValue([
        { id: 'ch-1', order: 0, aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
      ] as any);
      prismaMock.chapter.updateMany.mockRejectedValue(new Error('DB timeout'));
      prismaMock.section.findMany.mockResolvedValue([]);
      prismaMock.section.createMany.mockResolvedValue({ count: 2 } as any);
      prismaMock.searchResult.findMany.mockResolvedValue([]);

      const state = { ...baseState, currentChapterIndex: 0 };
      const result = await writerNode(state);

      expect(result.writingPhase).toBe('expanding');
      expect(result.currentSectionIndex).toBe(0);
    });
  });

  describe('generateSectionsOutline', () => {
    beforeEach(() => {
      prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
      prismaMock.section.findMany.mockResolvedValue([]);
      prismaMock.section.createMany.mockResolvedValue({ count: 2 } as any);
      prismaMock.searchResult.findMany.mockResolvedValue([]);
    });

    it('已有 sections 时应跳过并返回 expanding 阶段', async () => {
      prismaMock.section.findMany.mockResolvedValue([
        { id: 'sec-1', chapterId: mockChapterId, order: 0, title: 'Section 1' },
      ] as any);

      const state = { ...baseState, writingPhase: 'outline' as WritingPhase };
      const result = await generateSectionsOutline(state);

      expect(result.writingPhase).toBe('expanding');
      expect(result.currentSectionIndex).toBe(0);
    });

    it('应该成功生成并保存 sections', async () => {
      const state = { ...baseState, writingPhase: 'outline' as WritingPhase };
      const result = await generateSectionsOutline(state);

      expect(prismaMock.section.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            chapterId: mockChapterId,
            title: 'Introduction',
            keyPoints: ['Overview', 'Setup'],
            targetLength: 500,
            status: SectionStatus.OUTLINED,
          }),
          expect.objectContaining({
            chapterId: mockChapterId,
            title: 'Core Concepts',
            keyPoints: ['Basics', 'Examples'],
            targetLength: 800,
            status: SectionStatus.OUTLINED,
          }),
          expect.objectContaining({
            chapterId: mockChapterId,
            title: 'Advanced Topics',
            keyPoints: ['Deep Dive', 'Best Practices'],
            targetLength: 600,
            status: SectionStatus.OUTLINED,
          }),
        ],
      });

      expect(result.writingPhase).toBe('expanding');
    });

    it('生成的 sections 为空时应抛出错误', async () => {
      prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
      prismaMock.section.findMany.mockResolvedValue([]);

      // Override schema mock to return failure for empty sections
      const { chapterSectionsOutlineSchema } = await import('../../../src/agents/schemas/index.js');
      vi.mocked(chapterSectionsOutlineSchema.safeParse).mockReturnValueOnce({
        success: false,
        error: new Error('sections is empty'),
      } as any);

      const state = { ...baseState, writingPhase: 'outline' as WritingPhase };

      await expect(generateSectionsOutline(state)).rejects.toThrow('empty');
    });
  });

  describe('expandSection', () => {
    const mockSections = [
      { id: 'sec-1', chapterId: mockChapterId, order: 0, title: 'Section 1', keyPoints: ['point1'], targetLength: 500, content: null, status: SectionStatus.OUTLINED },
      { id: 'sec-2', chapterId: mockChapterId, order: 1, title: 'Section 2', keyPoints: ['point2'], targetLength: 600, content: null, status: SectionStatus.OUTLINED },
      { id: 'sec-3', chapterId: mockChapterId, order: 2, title: 'Section 3', keyPoints: ['point3'], targetLength: 700, content: null, status: SectionStatus.OUTLINED },
    ];

    beforeEach(() => {
      // Reset mutable mock responses (restore from Error objects back to normal)
      mockResponses.sectionContent = {
        content: 'This is detailed section content about the topic. ' +
          'It covers all the key points in detail with examples and explanations. '.repeat(20),
      };
      mockResponses.sectionContinuation = {
        content: 'This is the continuation content that completes the truncated section. '.repeat(15),
      };

      prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
      prismaMock.section.findMany.mockResolvedValue(mockSections as any);
      prismaMock.section.update.mockResolvedValue({} as any);
      prismaMock.searchResult.findMany.mockResolvedValue([
        { title: 'React Docs', url: 'http://react.dev', snippet: 'Official', isOfficial: true, sourceType: 'OFFICIAL', domainScore: 90 },
      ] as any);
    });

    it('所有 sections 完成时应进入 merging 阶段', async () => {
      const state = {
        ...baseState,
        writingPhase: 'expanding' as WritingPhase,
        currentSectionIndex: 3,
      };

      const result = await expandSection(state);

      expect(result.writingPhase).toBe('merging');
    });

    it('应该更新 section 内容并标记完成', async () => {
      prismaMock.section.update.mockResolvedValue({ id: 'sec-1' } as any);

      const state = {
        ...baseState,
        writingPhase: 'expanding' as WritingPhase,
        currentSectionIndex: 0,
      };

      const result = await expandSection(state);

      expect(prismaMock.section.update).toHaveBeenCalledWith({
        where: { id: 'sec-1' },
        data: expect.objectContaining({
          content: expect.any(String),
          status: SectionStatus.COMPLETED,
        }),
      });

      expect(result.currentSectionIndex).toBe(1);
    });

    it('续写后仍然截断时应抛出错误', async () => {
      mockResponses.sectionContent.content = 'Short';
      mockResponses.sectionContinuation.content = 'Also short';

      const state = {
        ...baseState,
        writingPhase: 'expanding' as WritingPhase,
        currentSectionIndex: 0,
      };

      await expect(expandSection(state)).rejects.toThrow('still truncated after continuation');
    });

    it('LLM 输出被截断时应从原始输出提取内容并续写', async () => {
      const longText = 'This is detailed section content that covers all key points with examples. ';
      const truncatedOutput = '```json\n{\n  "content": "' + longText.repeat(3);
      const error = new Error('Failed to parse') as Error & { llmOutput: string };
      error.llmOutput = truncatedOutput;
      mockResponses.sectionContent = error;
      mockResponses.sectionContinuation = { content: longText.repeat(10) };

      const state = {
        ...baseState,
        writingPhase: 'expanding' as WritingPhase,
        currentSectionIndex: 0,
      };

      const result = await expandSection(state);

      expect(result.currentSectionIndex).toBe(1);
      expect(prismaMock.section.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: SectionStatus.COMPLETED }),
        })
      );
    });

    it('最后一个 section 完成时应返回 merging 阶段', async () => {
      const state = {
        ...baseState,
        writingPhase: 'expanding' as WritingPhase,
        currentSectionIndex: 2,
      };

      const result = await expandSection(state);

      expect(result.writingPhase).toBe('merging');
      expect(result.currentSectionIndex).toBeUndefined();
    });
  });

  describe('mergeSections', () => {
    const longContent = 'This is a very long section content that exceeds the minimum requirement of 200 characters. It needs to be long enough so that when combined with other sections, the total merged content passes the validation check for minimum content length requirement of the chapter. Here is more text to make sure it is definitely over 200 characters.';
    const mockCompletedSections = [
      { id: 'sec-1', chapterId: mockChapterId, order: 0, title: 'Section 1', content: longContent, codeBlocks: [], status: SectionStatus.COMPLETED },
      { id: 'sec-2', chapterId: mockChapterId, order: 1, title: 'Section 2', content: longContent, codeBlocks: [], status: SectionStatus.COMPLETED },
    ];

    beforeEach(() => {
      prismaMock.chapter.findMany.mockResolvedValue(mockChapters as any);
      prismaMock.section.findMany.mockResolvedValue(mockCompletedSections as any);
      prismaMock.chapter.update.mockResolvedValue({} as any);
      prismaMock.tutorialGeneration.update.mockResolvedValue({} as any);
      prismaMock.generationReview.create.mockResolvedValue({ id: 'review-123' } as any);
    });

    it('应该合并 sections 为完整章节并进入自动校验', async () => {
      const state = {
        ...baseState,
        writingPhase: 'merging' as WritingPhase,
      };

      const result = await mergeSections(state);

      expect(prismaMock.chapter.update).toHaveBeenCalledWith({
        where: { id: mockChapterId },
        data: {
          aiGenerationStatus: ChapterAIGenerationStatus.VALIDATING,
        },
      });

      expect(result.status).toBe(GenerationStatus.VALIDATING);
      expect(result.writingPhase).toBe('validatingChapter');
    });

    it('无 completed sections 时应抛出错误', async () => {
      prismaMock.section.findMany.mockResolvedValue([]);

      const state = {
        ...baseState,
        writingPhase: 'merging' as WritingPhase,
      };

      await expect(mergeSections(state)).rejects.toThrow('No sections found');
    });

    it('合并内容太短时应抛出错误', async () => {
      prismaMock.section.findMany.mockResolvedValue([
        { id: 'sec-1', chapterId: mockChapterId, order: 0, title: 'Section 1', content: 'Short', codeBlocks: [], status: SectionStatus.COMPLETED, targetLength: 500 },
      ] as any);

      const state = {
        ...baseState,
        writingPhase: 'merging' as WritingPhase,
      };

      await expect(mergeSections(state)).rejects.toThrow('too short');
    });

    it('小节内容低于 targetLength 60% 时应拒绝合并', async () => {
      prismaMock.section.findMany.mockResolvedValue([
        { id: 'sec-1', chapterId: mockChapterId, order: 0, title: 'Section 1', content: longContent, codeBlocks: [], status: SectionStatus.COMPLETED, targetLength: 500 },
        { id: 'sec-2', chapterId: mockChapterId, order: 1, title: 'Section 2', content: 'Too short', codeBlocks: [], status: SectionStatus.COMPLETED, targetLength: 1000 },
      ] as any);

      const state = {
        ...baseState,
        writingPhase: 'merging' as WritingPhase,
      };

      await expect(mergeSections(state)).rejects.toThrow('Section "Section 2" content too short');
    });

    it('存在未完成小节时应拒绝合并', async () => {
      prismaMock.section.findMany.mockResolvedValue([
        { id: 'sec-1', chapterId: mockChapterId, order: 0, title: 'Section 1', content: longContent, codeBlocks: [], status: SectionStatus.COMPLETED, targetLength: 500 },
        { id: 'sec-2', chapterId: mockChapterId, order: 1, title: 'Section 2', content: longContent, codeBlocks: [], status: SectionStatus.OUTLINED, targetLength: 500 },
      ] as any);

      const state = {
        ...baseState,
        writingPhase: 'merging' as WritingPhase,
      };

      await expect(mergeSections(state)).rejects.toThrow('incomplete section');
    });

    it('合并后应返回自动校验状态', async () => {
      const state = {
        ...baseState,
        writingPhase: 'merging' as WritingPhase,
      };

      const result = await mergeSections(state);

      // 创建 review 和更新 tutorialGeneration 已移到 validatorNode
      expect(prismaMock.tutorialGeneration.update).not.toHaveBeenCalled();
      expect(result.status).toBe(GenerationStatus.VALIDATING);
      expect(result.writingPhase).toBe('validatingChapter');
    });
  });

  describe('extractContentFromTruncatedOutput', () => {
    it('应从 markdown code block 中提取 content', () => {
      const raw = '```json\n{"content": "Hello world"}\n```';
      expect(extractContentFromTruncatedOutput(raw)).toBe('Hello world');
    });

    it('应处理未闭合的 markdown code block', () => {
      const raw = '```json\n{"content": "Truncated content';
      expect(extractContentFromTruncatedOutput(raw)).toBe('Truncated content');
    });

    it('应处理无 markdown fence 的原始 JSON', () => {
      const raw = '{"content": "Plain JSON content"}';
      expect(extractContentFromTruncatedOutput(raw)).toBe('Plain JSON content');
    });

    it('应正确处理转义序列', () => {
      const raw = '{"content": "Line1\\nLine2\\tTab"}';
      expect(extractContentFromTruncatedOutput(raw)).toBe('Line1\nLine2\tTab');
    });

    it('应处理 Unicode 转义', () => {
      const raw = '{"content": "Hello \\u4e2d\\u6587"}';
      expect(extractContentFromTruncatedOutput(raw)).toBe('Hello 中文');
    });

    it('应处理转义引号', () => {
      const raw = '{"content": "He said \\"hello\\""}';
      expect(extractContentFromTruncatedOutput(raw)).toBe('He said "hello"');
    });

    it('截断的 Unicode 转义序列应丢弃不完整部分', () => {
      const raw = '{"content": "End with unicode \\u12"}';
      expect(extractContentFromTruncatedOutput(raw)).toBe('End with unicode u12');
    });

    it('无 content 字段时返回 null', () => {
      const raw = '{"other": "value"}';
      expect(extractContentFromTruncatedOutput(raw)).toBeNull();
    });

    it('空字符串返回 null', () => {
      expect(extractContentFromTruncatedOutput('')).toBeNull();
    });

    it('content 内部包含 triple backtick 时应捕获到正确结尾', () => {
      const raw = '```json\n{"content": "Some text\\n\\n```\\ncode\\n```\\n\\nMore text"}\n```';
      expect(extractContentFromTruncatedOutput(raw)).toBe('Some text\n\n```\ncode\n```\n\nMore text');
    });

    it('无闭合 fence 时应捕获到末尾', () => {
      const raw = '```json\n{"content": "No closing fence"}';
      expect(extractContentFromTruncatedOutput(raw)).toBe('No closing fence');
    });
  });
});
