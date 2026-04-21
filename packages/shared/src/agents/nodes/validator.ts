import { getModel } from '../../core/model-factory.js';
import { validateChapterPrompt } from '../prompts/validator.js';
import { TutorialGenState, ValidationIssueData } from '../state.js';
import { logger } from '../../core/logger.js';
import { GenerationStatus, ReviewStage, ChapterAIGenerationStatus, SectionStatus } from '@prisma/client';
import { getPrismaContext, hasPrismaContext } from '../../core/prisma-context.js';
import { extractTextFromContent, sanitizeLlmJson } from '../utils.js';
import { createChapterReview } from './human-review.js';

const MAX_REVISION_ATTEMPTS = 3;

/**
 * 重置章节状态以便重写
 */
async function resetChapterForRewrite(chapterId: string): Promise<void> {
  await getPrismaContext().chapter.update({
    where: { id: chapterId },
    data: {
      validationIssues: [],
      aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
    },
  });

  await getPrismaContext().section.updateMany({
    where: { chapterId },
    data: {
      content: null,
      status: SectionStatus.OUTLINED,
    },
  });
}

/**
 * 实时合并指定章节的所有 Section 内容（作为章节内容唯一真实数据源）
 */
async function mergeSectionsContent(chapterId: string): Promise<{
  mergedContent: string;
}> {
  const sections = await getPrismaContext().section.findMany({
    where: { chapterId },
    orderBy: { order: 'asc' },
  });

  const sectionContents: string[] = [];

  for (const section of sections) {
    if (section.content?.trim()) {
      sectionContents.push(`## ${section.title}\n\n${section.content}`);
    }
  }

  return {
    mergedContent: sectionContents.join('\n\n'),
  };
}

/**
 * 检查章节内容完整性（长度、截断迹象、代码块闭合）
 */
export async function checkContentCompleteness(
  chapterId: string,
  content: string
): Promise<ValidationIssueData[]> {
  const sections = await getPrismaContext().section.findMany({
    where: { chapterId },
    orderBy: { order: 'asc' },
  });

  const issues: ValidationIssueData[] = [];
  if (!sections || sections.length === 0) return issues;

  // 检查每个 section 的生成状态和内容长度
  for (const section of sections) {
    if (section.status !== SectionStatus.COMPLETED) {
      issues.push({
        type: 'completeness',
        severity: 'error',
        description: `小节 "${section.title}" 尚未完成生成（状态: ${section.status}）`,
        suggestion: '确保所有小节都已成功生成后再合并章节',
      });
    }

    const sectionContent = section.content || '';
    const minSectionLength = Math.floor((section.targetLength || 500) * 0.6);
    if (sectionContent.length < minSectionLength) {
      issues.push({
        type: 'completeness',
        severity: 'error',
        description: `小节 "${section.title}" 内容长度不足（${sectionContent.length} 字，预期至少 ${minSectionLength} 字）`,
        suggestion: '补充该小节内容，确保达到目标字数的 60% 以上',
      });
    }
  }

  // 检查截断迹象（排除分号，避免误报正常代码）
  const trimmed = content.trim();
  const incompleteEndings = ['...', '：', '```', '`', '——', '—', '-', '>', ':'];
  for (const ending of incompleteEndings) {
    if (trimmed.endsWith(ending)) {
      issues.push({
        type: 'completeness',
        severity: 'error',
        description: `章节内容结尾不完整，以 "${ending}" 结束，可能存在截断`,
        suggestion: '重新生成或续写该章节，确保结尾完整',
      });
      break;
    }
  }

  // 检查代码块是否闭合
  const backtickMatches = content.match(/```/g);
  if (backtickMatches && backtickMatches.length % 2 !== 0) {
    issues.push({
      type: 'completeness',
      severity: 'error',
      description: '章节内容中 Markdown 代码块未闭合',
      suggestion: '检查并补全代码块的结束标记',
    });
  }

  return issues;
}

export function shouldContinueValidating(state: TutorialGenState): 'revise' | 'finish' {
  // 如果状态是 WRITING，说明需要修订
  if (state.status === GenerationStatus.WRITING) {
    return 'revise';
  }
  return 'finish';
}

/**
 * 校验单个章节，返回校验结果和是否通过
 */
async function validateSingleChapter(
  chapter: any,
  searchResults: { title: string; url: string; snippet: string }[],
  revisionAttempts: Record<string, number>
): Promise<{ issues: ValidationIssueData[]; isPass: boolean; shouldRevise: boolean }> {
  const existingIssues = ((chapter.validationIssues as unknown) as ValidationIssueData[]) || [];
  let issues: ValidationIssueData[] = [...existingIssues];
  let isPass = issues.length === 0;

  // 实时从 Section 表合并内容（Chapter.content 已废弃）
  const { mergedContent } = await mergeSectionsContent(chapter.id);

  // 先执行轻量的内容完整性检查，失败则跳过昂贵的 AI 校验
  const completenessIssues = await checkContentCompleteness(chapter.id, mergedContent);
  if (completenessIssues.length > 0) {
    issues.push(...completenessIssues);
    isPass = false;
    logger.warn(
      { chapter: chapter.title, issueCount: completenessIssues.length },
      'Content completeness check failed, skipping AI validation'
    );
  } else if (existingIssues.length === 0) {
    const prompt = validateChapterPrompt(
      {
        order: chapter.order,
        title: chapter.title,
        content: mergedContent,
      },
      searchResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }))
    );

    const response = await (await getModel({ temperature: 0.2 })).invoke(prompt);
    const responseContent = extractTextFromContent(response.content);

    try {
      const codeBlockMatch = responseContent.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : responseContent;
      const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const sanitized = sanitizeLlmJson(jsonMatch[0]);
        const parsed = JSON.parse(sanitized);
        issues = parsed.issues || [];
        isPass = parsed.isPass ?? true;
      }
    } catch (e) {
      logger.warn({ err: e, content: responseContent }, 'Failed to parse validation report');
    }
  } else {
    logger.info(
      { chapter: chapter.title, issueCount: existingIssues.length },
      'Using existing validation results for chapter'
    );
  }

  // 更新章节验证状态
  if (existingIssues.length === 0 || issues.length !== existingIssues.length) {
    await getPrismaContext().chapter.update({
      where: { id: chapter.id },
      data: {
        validationIssues: issues as any,
      },
    });
  }

  const currentAttempts = revisionAttempts[chapter.id] || 0;
  const shouldRevise = !isPass && issues.some((i) => i.severity === 'error') && currentAttempts < MAX_REVISION_ATTEMPTS;
  if (shouldRevise) {
    revisionAttempts[chapter.id] = currentAttempts + 1;
  }

  logger.info(
    {
      chapter: chapter.title,
      issueCount: issues.length,
      isPass,
    },
    'Validation completed for chapter'
  );

  return { issues, isPass, shouldRevise };
}

export async function validatorNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!hasPrismaContext()) {
    throw new Error('Prisma client not set. Call setPrismaContext() before running the graph.');
  }

  const isChapterMode = state.writingPhase === 'validatingChapter';

  const chapters = await getPrismaContext().chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  if (chapters.length === 0) {
    throw new Error('No chapters found for validation');
  }

  const searchResults = await getPrismaContext().searchResult.findMany({
    where: { generationId: state.generationId },
    select: { title: true, url: true, snippet: true },
  });

  const revisionAttempts = { ...state.revisionAttempts };

  // 单章校验模式
  if (isChapterMode) {
    const currentChapter = chapters[state.currentChapterIndex];
    // 检查章节是否有已完成的 sections（章节内容真实来源）
    const completedSections = await getPrismaContext().section.findMany({
      where: { chapterId: currentChapter.id, status: SectionStatus.COMPLETED },
    });
    if (!currentChapter || completedSections.length === 0) {
      throw new Error(`No completed sections found for chapter at index ${state.currentChapterIndex}`);
    }

    logger.info(
      { chapter: currentChapter.title, generationId: state.generationId },
      'Starting chapter auto-validation'
    );

    const { isPass, shouldRevise } = await validateSingleChapter(
      currentChapter,
      searchResults,
      revisionAttempts
    );

    if (!isPass) {
      if (shouldRevise) {
        logger.warn(
          { chapter: currentChapter.title, generationId: state.generationId },
          'Chapter auto-validation failed, resetting for rewrite'
        );
        await resetChapterForRewrite(currentChapter.id);
        return {
          status: GenerationStatus.WRITING,
          writingPhase: undefined,
          revisionAttempts,
        };
      }
      // 超过最大修订次数，仍然放行到人工审核
      logger.warn(
        { chapter: currentChapter.title, generationId: state.generationId },
        'Chapter auto-validation failed but max revisions reached, proceeding to human review'
      );
    }

    // 校验通过或超次数，创建审核记录并进入人工审核
    const { mergedContent } = await mergeSectionsContent(currentChapter.id);
    const sections = await getPrismaContext().section.findMany({
      where: { chapterId: currentChapter.id },
      orderBy: { order: 'asc' },
    });
    const review = await createChapterReview(
      state.generationId,
      state.currentChapterIndex,
      currentChapter.title,
      mergedContent,
      currentChapter.id,
      sections.map((s) => ({
        id: s.id,
        order: s.order,
        title: s.title,
        keyPoints: s.keyPoints,
        status: s.status,
        targetLength: s.targetLength,
      }))
    );

    await getPrismaContext().chapter.update({
      where: { id: currentChapter.id },
      data: { aiGenerationStatus: ChapterAIGenerationStatus.READY },
    });

    await getPrismaContext().course.update({
      where: { id: currentChapter.courseId },
      data: { aiGenerationStatus: ChapterAIGenerationStatus.READY },
    });

    await getPrismaContext().tutorialGeneration.update({
      where: { id: state.generationId },
      data: {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.CHAPTER_REVIEW,
        currentReviewId: review.id,
      },
    });

    logger.info(
      {
        chapter: currentChapter.title,
        reviewId: review.id,
        generationId: state.generationId,
      },
      'Chapter auto-validation passed, pending human review'
    );

    return {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.CHAPTER_REVIEW,
      pendingReviewId: review.id,
      writingPhase: undefined,
    };
  }

  // 全量校验模式（所有章节完成后的最终校验）
  let allPassed = true;
  let hasErrorsToRevise = false;

  for (const chapter of chapters) {
    // 检查章节是否有已完成的 sections（Chapter.content 已废弃）
    const completedSections = await getPrismaContext().section.findMany({
      where: { chapterId: chapter.id, status: SectionStatus.COMPLETED },
    });
    if (completedSections.length === 0) {
      logger.warn({ chapterId: chapter.id }, 'Skipping validation: no completed sections');
      continue;
    }

    logger.info(
      { chapter: chapter.title, generationId: state.generationId },
      'Starting final validator node for chapter'
    );

    try {
      const { isPass, shouldRevise } = await validateSingleChapter(
        chapter,
        searchResults,
        revisionAttempts
      );

      if (!isPass) {
        allPassed = false;
        if (shouldRevise) {
          hasErrorsToRevise = true;
        }
      }
    } catch (error) {
      logger.error(
        { err: error, chapterId: chapter.id, generationId: state.generationId },
        'Validator node failed for chapter'
      );
      throw error;
    }
  }

  logger.info(
    { allPassed, hasErrorsToRevise, generationId: state.generationId },
    'All chapters validated'
  );

  if (hasErrorsToRevise) {
    return {
      status: GenerationStatus.WRITING,
      revisionAttempts,
    };
  }

  // 所有章节校验完成，创建最终练习审核记录
  const review = await getPrismaContext().generationReview.create({
    data: {
      generationId: state.generationId,
      stage: ReviewStage.EXERCISE_REVIEW,
      reviewData: {
        message: 'All chapters completed. Approve to finalize.',
      },
    },
  });

  await getPrismaContext().tutorialGeneration.update({
    where: { id: state.generationId },
    data: {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.EXERCISE_REVIEW,
      currentReviewId: review.id,
    },
  });

  return {
    status: GenerationStatus.PENDING_REVIEW,
    currentReviewStage: ReviewStage.EXERCISE_REVIEW,
    pendingReviewId: review.id,
    revisionAttempts,
  };
}
