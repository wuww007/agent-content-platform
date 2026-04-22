import {
  createGLMSectionsOutlineLLM as createSectionsOutlineLLM,
  createSectionContentLLM,
  createSectionContinuationLLM,
} from '../../core/llm-tools.js';
import {
  generateSectionsPrompt,
  expandSectionPrompt,
  continueSectionPrompt,
} from '../prompts/writer.js';
import { TutorialGenState, WritingPhase } from '../state.js';
import { logger } from '../../core/logger.js';
import {
  GenerationStatus,
  ChapterAIGenerationStatus,
  SectionStatus,
  SourceType,
  ReviewStage,
} from '@prisma/client';
import {
  chapterSectionsOutlineSchema,
  ChapterSectionsOutline,
  SectionContent,
} from '../schemas/index.js';
import { getPrismaContext, hasPrismaContext } from '../../core/prisma-context.js';
import { queryContext7Docs } from '../tools/context7-docs.js';

const sectionsOutlineLLM = createSectionsOutlineLLM();
const sectionContentLLM = createSectionContentLLM();
const sectionContinuationLLM = createSectionContinuationLLM();

/**
 * 计算搜索结果与section的相关性
 */
function calculateSectionRelevance(
  searchResults: Array<{ title: string; url: string; snippet: string; isOfficial: boolean; sourceType: SourceType; domainScore: number }>,
  section: { title: string; keyPoints: string[] }
): Array<{ title: string; url: string; snippet: string; isOfficial: boolean; sourceType: SourceType; domainScore: number; relevanceScore: number; compositeScore: number }> {
  const sectionKeywords = [
    section.title.toLowerCase(),
    ...section.keyPoints.map(k => k.toLowerCase()),
  ].join(' ');

  return searchResults.map(r => {
    const text = (r.title + ' ' + r.snippet).toLowerCase();
    const keywords = sectionKeywords.split(/\s+/).filter(k => k.length > 2);
    const matchCount = keywords.filter(k => text.includes(k)).length;
    const relevanceScore = keywords.length > 0 ? matchCount / keywords.length : 0;

    // 综合分数：相关性 × 可信度
    const compositeScore = relevanceScore * (r.domainScore / 100);

    return {
      ...r,
      relevanceScore,
      compositeScore,
    };
  });
}

/**
 * 获取与section最相关的搜索结果
 */
function getRelevantSourcesForSection(
  section: { title: string; keyPoints: string[] },
  allResults: Array<{ title: string; url: string; snippet: string; isOfficial: boolean; sourceType: SourceType; domainScore: number }>,
  maxResults: number = 5
): Array<{ title: string; url: string; snippet: string; isOfficial: boolean; sourceType: SourceType; domainScore: number; relevanceScore: number }> {
  // 计算相关性
  const withRelevance = calculateSectionRelevance(allResults, section);

  // 按综合分数排序，取前N
  return withRelevance
    .sort((a, b) => b.compositeScore - a.compositeScore)
    .slice(0, maxResults)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    .map(({ compositeScore, ...rest }) => rest);
}

/**
 * 检测内容是否被截断
 * 检查结尾是否完整、代码块是否闭合、字数是否达标
 */
function getMinSectionLength(targetLength: number | null | undefined): number {
  return Math.floor((targetLength || 500) * 0.6);
}

function isContentTruncated(
  content: string,
  targetLength: number | null | undefined
): { truncated: boolean; reason?: string } {
  // 1. 检查字数是否达到目标长度的 60%
  const minLength = getMinSectionLength(targetLength);
  if (content.length < minLength) {
    return { truncated: true, reason: `字数不足（${content.length} / ${targetLength || 500}）` };
  }

  // 2. 检查是否以明显不完整的标记结尾
  const trimmed = content.trim();
  const incompleteEndings = ['...', '```', '——', '—'];
  for (const ending of incompleteEndings) {
    if (trimmed.endsWith(ending)) {
      return { truncated: true, reason: `内容结尾不完整，以 "${ending}" 结束` };
    }
  }

  // 4. 检查 content 中的 ``` 是否成对
  const backtickMatches = content.match(/```/g);
  if (backtickMatches && backtickMatches.length % 2 !== 0) {
    return { truncated: true, reason: 'Markdown 代码块未闭合' };
  }

  return { truncated: false };
}

/**
 * 从截断的 LLM 原始输出中提取 content 字段值。
 * 当 maxTokens 导致 JSON 被截断时，尝试提取已生成的 content 文本。
 */
export function extractContentFromTruncatedOutput(rawOutput: string): string | null {
  try {
    // 1. 从 markdown code block 中提取 JSON 文本
    const jsonMatch = rawOutput.match(/```json\s*([\s\S]*)(?:```|$)/);
    const jsonText = jsonMatch ? jsonMatch[1].trim() : rawOutput.trim();

    // 2. 定位 "content" 字段的值起始位置
    const contentRegex = /"content"\s*:\s*"/g;
    let match: RegExpExecArray | null = null;
    let lastMatch: RegExpExecArray | null = null;
    while ((match = contentRegex.exec(jsonText)) !== null) {
      lastMatch = match;
    }
    if (!lastMatch) return null;

    const startIdx = lastMatch.index + lastMatch[0].length;
    let content = '';
    let i = startIdx;

    // 3. 手动解析 JSON 字符串（处理转义字符）
    while (i < jsonText.length) {
      const ch = jsonText[i];
      if (ch === '\\') {
        if (i + 1 >= jsonText.length) {
          // 转义序列被截断，丢弃不完整的转义
          break;
        }
        const next = jsonText[i + 1];
        switch (next) {
          case 'n': content += '\n'; break;
          case 't': content += '\t'; break;
          case 'r': content += '\r'; break;
          case 'b': content += '\b'; break;
          case 'f': content += '\f'; break;
          case 'u': {
            // \uXXXX unicode escape
            const hex = jsonText.slice(i + 2, i + 6);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              content += String.fromCharCode(parseInt(hex, 16));
              i += 4; // extra 4 consumed below
            } else {
              content += next;
            }
            break;
          }
          default: content += next; break; // ", \, / etc.
        }
        i += 2;
      } else if (ch === '"') {
        // 字符串正常结束
        break;
      } else {
        content += ch;
        i++;
      }
    }

    return content.length > 0 ? content : null;
  } catch {
    return null;
  }
}

/**
 * 根据当前状态决定下一步操作
 * 路由逻辑：
 * 1. 如果当前章节已有内容，跳过本章（返回 'write' 表示继续写下一章）
 * 2. 根据 writingPhase 决定阶段：outline -> expanding -> merging
 * 3. 所有章节完成则进入 validate
 */
export function shouldContinueWriting(
  state: TutorialGenState
): 'plan' | 'outline' | 'expanding' | 'merging' | 'write' | 'validatingChapter' | 'validate' | 'humanReview' {
  // 如果章节丢失需要回退到 planner 重新生成大纲
  if (state.status === GenerationStatus.PLANNING) {
    return 'plan';
  }

  // 如果正在等待人工审核，直接去 humanReview
  if (state.status === GenerationStatus.PENDING_REVIEW) {
    return 'humanReview';
  }

  // 如果有 writingPhase，按阶段路由
  if (state.writingPhase === 'outline') {
    return 'outline';
  }
  if (state.writingPhase === 'expanding') {
    return 'expanding';
  }
  if (state.writingPhase === 'merging') {
    return 'merging';
  }
  if (state.writingPhase === 'validatingChapter') {
    return 'validatingChapter';
  }

  // 如果已进入验证阶段（所有章节完成后的全量校验）
  if (state.status === GenerationStatus.VALIDATING) {
    return 'validate';
  }

  // 没有 phase 时，继续标准写作流程
  return 'write';
}

/**
 * 主路由函数 - 根据 writingPhase 分发到不同的处理逻辑
 */
export async function writerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!hasPrismaContext()) {
    throw new Error(
      'Prisma client not set. Call setPrismaContext() before running the graph.'
    );
  }

  // 防御性状态过渡：如果直接从 plannerReviewer 进入 writer，
  // 确保 generation 状态已从 PENDING_REVIEW/OUTLINE_REVIEW 推进到 WRITING
  if (
    state.status === GenerationStatus.PENDING_REVIEW &&
    state.currentReviewStage === ReviewStage.OUTLINE_REVIEW
  ) {
    logger.info(
      { generationId: state.generationId },
      'Defensive state transition: PENDING_REVIEW/OUTLINE_REVIEW -> WRITING'
    );
    await getPrismaContext().tutorialGeneration.update({
      where: { id: state.generationId },
      data: {
        status: GenerationStatus.WRITING,
        currentReviewStage: null,
        currentReviewId: null,
      },
    });
  }

  const chapters = await getPrismaContext().chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  if (chapters.length === 0) {
    logger.warn(
      { generationId: state.generationId },
      'No chapters found, falling back to planner'
    );
    await getPrismaContext().tutorialGeneration.update({
      where: { id: state.generationId },
      data: {
        status: GenerationStatus.PLANNING,
        currentReviewStage: null,
        currentReviewId: null,
        outlineApproved: false,
        chaptersApproved: false,
      },
    });
    return {
      status: GenerationStatus.PLANNING,
      outlineApproved: false,
      chaptersApproved: false,
      writingPhase: undefined,
      currentSectionIndex: undefined,
    };
  }

  // 所有章节已完成
  if (state.currentChapterIndex >= chapters.length) {
    logger.info(
      { generationId: state.generationId, totalChapters: chapters.length },
      'All chapters written, moving to validation'
    );
    return {
      status: GenerationStatus.VALIDATING,
    };
  }

  const currentChapter = chapters[state.currentChapterIndex];

  // 清理历史残留的"生成中"标记，保持数据库状态与 checkpoint 严格一致
  try {
    const cleaned = await getPrismaContext().chapter.updateMany({
      where: {
        generationId: state.generationId,
        id: { not: currentChapter.id },
        aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
      },
      data: {
        aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE,
      },
    });
    if (cleaned.count > 0) {
      logger.info(
        { generationId: state.generationId, count: cleaned.count, currentChapterIndex: state.currentChapterIndex },
        'Cleaned up stale GENERATING chapter status'
      );
    }
  } catch (err) {
    logger.error(
      { err, generationId: state.generationId },
      'Failed to clean up stale GENERATING status, continuing'
    );
  }

  logger.info(
    {
      chapter: currentChapter.title,
      index: state.currentChapterIndex,
      generationId: state.generationId,
      phase: state.writingPhase || 'none',
    },
    'Writer node routing'
  );

  // 幂等性检查：如果本章已就绪（READY），跳过；否则需要重新生成
  if (currentChapter.aiGenerationStatus === ChapterAIGenerationStatus.READY) {
    logger.info(
      {
        chapter: currentChapter.title,
        index: state.currentChapterIndex,
        generationId: state.generationId,
      },
      'Chapter already ready, skipping write'
    );
    const nextIndex = state.currentChapterIndex + 1;
    return {
      currentChapterIndex: nextIndex,
      writingPhase: undefined,
      currentSectionIndex: undefined,
      status:
        nextIndex >= chapters.length
          ? GenerationStatus.VALIDATING
          : state.status,
    };
  }

  // 标记当前章节和课程为生成中
  if (currentChapter.aiGenerationStatus !== ChapterAIGenerationStatus.GENERATING) {
    await getPrismaContext().$transaction([
      getPrismaContext().chapter.update({
        where: { id: currentChapter.id },
        data: { aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
      }),
      getPrismaContext().course.update({
        where: { id: currentChapter.courseId },
        data: { aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
      }),
    ]);
  } else {
    await getPrismaContext().course.update({
      where: { id: currentChapter.courseId },
      data: { aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
    });
  }

  // 根据 phase 路由
  if (!state.writingPhase) {
    // 开始新的章节写作流程 - 先生成 sections 大纲
    return generateSectionsOutline(state);
  }

  if (state.writingPhase === 'outline') {
    return generateSectionsOutline(state);
  }

  if (state.writingPhase === 'expanding') {
    return expandSection(state);
  }

  if (state.writingPhase === 'merging') {
    return mergeSections(state);
  }

  // 未知 phase，重置并开始新的流程
  logger.warn(
    { phase: state.writingPhase, generationId: state.generationId },
    'Unknown writing phase, resetting to outline'
  );
  return generateSectionsOutline(state);
}

/**
 * 生成章节的小节大纲
 * 将章节拆分为多个 sections，每个 section 有明确的目标和内容要点
 * 将sections数据保存到数据库，而不是state
 */
export async function generateSectionsOutline(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  const chapters = await getPrismaContext().chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  const currentChapter = chapters[state.currentChapterIndex];

  // 幂等性检查：如果已有sections，直接进入expanding阶段
  const existingSections = await getPrismaContext().section.findMany({
    where: { chapterId: currentChapter.id },
    orderBy: { order: 'asc' },
  });

  if (existingSections.length > 0) {
    logger.info(
      {
        chapter: currentChapter.title,
        sectionCount: existingSections.length,
        generationId: state.generationId,
      },
      'Sections already exist, skipping outline generation'
    );
    return {
      writingPhase: 'expanding' as WritingPhase,
      currentSectionIndex: 0,
    };
  }

  logger.info(
    {
      chapter: currentChapter.title,
      index: state.currentChapterIndex,
      generationId: state.generationId,
    },
    'Generating sections outline'
  );

  // 获取搜索结果（带可信度信息）
  const searchResults = await getPrismaContext().searchResult.findMany({
    where: { generationId: state.generationId },
    select: { title: true, url: true, snippet: true, isOfficial: true, sourceType: true, domainScore: true },
    orderBy: [
      { isOfficial: 'desc' },
      { domainScore: 'desc' },
    ],
    take: 10,
  });

  try {
    const prompt = generateSectionsPrompt(
      {
        order: currentChapter.order,
        title: currentChapter.title,
        description: currentChapter.outlineDescription || '',
        keyPoints: (currentChapter.keyPoints as string[]) || [],
      },
      searchResults.map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
      }))
    );

    // 调用 LLM 生成 sections 大纲
    const result = (await sectionsOutlineLLM.invoke(prompt)) as ChapterSectionsOutline;

    const parsed = chapterSectionsOutlineSchema.safeParse(result);
    if (!parsed.success) {
      logger.error(
        { error: parsed.error, result },
        'Sections outline validation failed'
      );
      throw new Error(`Invalid sections format: ${parsed.error.message}`);
    }

    const { sections } = parsed.data;

    if (!sections || sections.length === 0) {
      logger.warn(
        { chapter: currentChapter.title },
        'Generated sections is empty'
      );
      throw new Error('Generated sections outline is empty');
    }

    // 创建数据库记录 - 将sections保存到数据库
    await getPrismaContext().section.createMany({
      data: sections.map((s, idx) => ({
        chapterId: currentChapter.id,
        order: idx,
        title: s.title,
        keyPoints: s.keyPoints,
        targetLength: s.targetLength,
        status: SectionStatus.OUTLINED,
      })),
    });

    logger.info(
      {
        chapter: currentChapter.title,
        sectionCount: sections.length,
        generationId: state.generationId,
      },
      'Sections outline generated and saved to database'
    );

    // 进入 expanding 阶段，从第一个 section 开始
    return {
      writingPhase: 'expanding' as WritingPhase,
      currentSectionIndex: 0,
    };
  } catch (error) {
    logger.error(
      {
        err: error,
        chapterIndex: state.currentChapterIndex,
        generationId: state.generationId,
      },
      'Generate sections outline failed'
    );
    throw error;
  }
}

/**
 * 展开单个 section 的内容
 * 从数据库读取sections，逐个展开，更新数据库
 */
export async function expandSection(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (state.currentSectionIndex === undefined) {
    throw new Error('No currentSectionIndex found in state');
  }

  const chapters = await getPrismaContext().chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  const currentChapter = chapters[state.currentChapterIndex];

  // 从数据库读取当前章节的所有sections
  const sections = await getPrismaContext().section.findMany({
    where: { chapterId: currentChapter.id },
    orderBy: { order: 'asc' },
  });

  if (sections.length === 0) {
    throw new Error(`No sections found for chapter ${currentChapter.id}`);
  }

  if (state.currentSectionIndex >= sections.length) {
    // 所有sections已完成，进入merging阶段
    logger.info(
      {
        chapter: currentChapter.title,
        generationId: state.generationId,
      },
      'All sections expanded, moving to merging'
    );
    return {
      writingPhase: 'merging' as WritingPhase,
    };
  }

  const currentSection = sections[state.currentSectionIndex];

  // 幂等性检查：如果 section 已完成且没有 revisionFeedback，跳过
  if (currentSection.status === SectionStatus.COMPLETED && !currentSection.revisionFeedback) {
    logger.info(
      {
        chapter: currentChapter.title,
        section: currentSection.title,
        sectionIndex: state.currentSectionIndex,
        generationId: state.generationId,
      },
      'Section already completed and no revision feedback, skipping'
    );
    const nextSectionIndex = state.currentSectionIndex + 1;
    if (nextSectionIndex >= sections.length) {
      return { writingPhase: 'merging' as WritingPhase };
    }
    return { currentSectionIndex: nextSectionIndex };
  }

  logger.info(
    {
      chapter: currentChapter.title,
      section: currentSection.title,
      sectionIndex: state.currentSectionIndex,
      totalSections: sections.length,
      generationId: state.generationId,
      hasRevisionFeedback: !!currentSection.revisionFeedback,
    },
    'Expanding section'
  );

  // 更新status为EXPANDING
  await getPrismaContext().section.update({
    where: { id: currentSection.id },
    data: { status: SectionStatus.EXPANDING },
  });

  // 获取搜索结果（带可信度信息）
  const allSearchResults = await getPrismaContext().searchResult.findMany({
    where: { generationId: state.generationId },
    select: { title: true, url: true, snippet: true, isOfficial: true, sourceType: true, domainScore: true },
  });

  // 筛选与当前section最相关的资料
  const relevantResults = getRelevantSourcesForSection(
    {
      title: currentSection.title,
      keyPoints: currentSection.keyPoints as string[],
    },
    allSearchResults,
    5 // 最多5条相关资料
  );

  // 如果是技术性内容，通过 Context7 补充官方文档参考
  let context7Results: Awaited<ReturnType<typeof queryContext7Docs>> = [];
  try {
    context7Results = await queryContext7Docs(
      currentSection.title,
      currentSection.keyPoints as string[]
    );
  } catch (err) {
    logger.warn(
      { err, section: currentSection.title },
      'Failed to query Context7 docs, continuing without them'
    );
  }

  // 合并资料：Context7 官方文档优先，然后是基于搜索的相关资料
  const combinedResults = [
    ...context7Results,
    ...relevantResults.map((r) => ({ ...r, fromContext7: false })),
  ].slice(0, 6); // 控制总数，避免 prompt 过长

  logger.info(
    {
      section: currentSection.title,
      totalSources: allSearchResults.length,
      selectedSources: relevantResults.length,
      officialCount: relevantResults.filter(r => r.isOfficial).length,
      context7Count: context7Results.length,
    },
    'Selected relevant sources for section'
  );

  // 构建上下文：前面已展开的 sections 的摘要
  // 从数据库读取已完成的sections作为上下文
  const completedSections = await getPrismaContext().section.findMany({
    where: {
      chapterId: currentChapter.id,
      status: SectionStatus.COMPLETED,
      order: { lt: currentSection.order },
    },
    orderBy: { order: 'asc' },
  });

  const contextSections = completedSections.map((s) => ({
    title: s.title,
    keyPoints: s.keyPoints as string[],
    content: s.content || '',
  }));

  try {
    let prompt = expandSectionPrompt(
      {
        id: currentSection.id,
        title: currentSection.title,
        keyPoints: currentSection.keyPoints as string[],
        targetLength: currentSection.targetLength,
      },
      contextSections,
      combinedResults.map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
        isOfficial: r.isOfficial,
        sourceType: r.sourceType,
        domainScore: r.domainScore,
        relevanceScore: r.relevanceScore,
        fromContext7: r.fromContext7,
      }))
    );

    // 如果有 revisionFeedback，追加修改要求到 prompt
    if (currentSection.revisionFeedback) {
      prompt += `\n\n## 修改要求\n请根据以下反馈修改内容：${currentSection.revisionFeedback}`;
    }

    // 调用 LLM 展开 section
    let content: string;
    try {
      const result = (await sectionContentLLM.invoke(prompt)) as SectionContent;
      content = result.content;
    } catch (invokeError) {
      // 解析失败时尝试从原始 LLM 输出中提取已生成的内容（应对 maxTokens 截断或格式偏差）
      const rawOutput = (invokeError as { llmOutput?: string }).llmOutput;
      if (rawOutput) {
        // 先尝试从截断的 JSON 中提取
        const extracted = extractContentFromTruncatedOutput(rawOutput);
        if (extracted && extracted.length >= 100) {
          logger.warn(
            {
              section: currentSection.title,
              extractedLength: extracted.length,
              generationId: state.generationId,
            },
            'Extracted content from truncated LLM output, will request continuation'
          );
          content = extracted;
        } else {
          const trimmed = rawOutput.trimStart();
          // 初始展开阈值 >=100（内容通常较长），续写阈值 >=50（片段较短）
          if (trimmed.length >= 100 && trimmed.match(/^#{1,6}\s/)) {
            // LLM 直接输出了 Markdown 而非 JSON，直接使用
            logger.warn(
              {
                section: currentSection.title,
                rawLength: rawOutput.length,
                generationId: state.generationId,
              },
              'LLM returned markdown instead of JSON, using raw output as content'
            );
            content = trimmed;
          } else {
            throw invokeError;
          }
        }
      } else {
        throw invokeError;
      }
    }

    // 检测内容是否被截断，如果被截断则调用续写 LLM
    const truncationCheck = isContentTruncated(content, currentSection.targetLength);
    if (truncationCheck.truncated) {
      logger.warn(
        {
          section: currentSection.title,
          reason: truncationCheck.reason,
          contentLength: content.length,
          targetLength: currentSection.targetLength,
        },
        'Section content appears truncated, requesting continuation'
      );

      const continuationPrompt = continueSectionPrompt(
        {
          id: currentSection.id,
          title: currentSection.title,
          keyPoints: currentSection.keyPoints as string[],
          targetLength: currentSection.targetLength,
        },
        content,
        truncationCheck.reason || '输出被截断',
        contextSections,
        combinedResults.map((r) => ({
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          isOfficial: r.isOfficial,
          sourceType: r.sourceType,
          domainScore: r.domainScore,
          relevanceScore: r.relevanceScore,
          fromContext7: r.fromContext7,
        }))
      );

      let continuationContent: string;
      try {
        const continuationResult = (await sectionContinuationLLM.invoke(continuationPrompt)) as SectionContent;
        continuationContent = continuationResult.content;
      } catch (continuationError) {
        const rawOutput = (continuationError as { llmOutput?: string }).llmOutput;
        if (rawOutput) {
          const extracted = extractContentFromTruncatedOutput(rawOutput);
          if (extracted && extracted.length >= 50) {
            logger.warn(
              {
                section: currentSection.title,
                extractedLength: extracted.length,
                generationId: state.generationId,
              },
              'Extracted continuation content from truncated LLM output'
            );
            continuationContent = extracted;
          } else {
            const trimmed = rawOutput.trimStart();
            if (trimmed.length >= 50 && trimmed.match(/^#{1,6}\s/)) {
              logger.warn(
                {
                  section: currentSection.title,
                  rawLength: rawOutput.length,
                  generationId: state.generationId,
                },
                'LLM returned markdown instead of JSON for continuation, using raw output'
              );
              continuationContent = trimmed;
            } else {
              throw continuationError;
            }
          }
        } else {
          throw continuationError;
        }
      }

      // 合并内容：直接追加续写内容
      content = content.trim() + '\n\n' + continuationContent.trim();

      // 续写后再次检查是否仍然截断
      const postCheck = isContentTruncated(content, currentSection.targetLength);
      if (postCheck.truncated) {
        logger.error(
          {
            section: currentSection.title,
            reason: postCheck.reason,
            contentLength: content.length,
          },
          'Section still truncated after continuation'
        );
        throw new Error(`Section still truncated after continuation: ${postCheck.reason}`);
      }

      logger.info(
        {
          section: currentSection.title,
          newContentLength: content.length,
        },
        'Section continuation applied'
      );
    }

    // 更新数据库中的section内容，并清除 revisionFeedback
    await getPrismaContext().section.update({
      where: { id: currentSection.id },
      data: {
        content,
        status: SectionStatus.COMPLETED,
        revisionFeedback: null,
      },
    });

    const nextSectionIndex = state.currentSectionIndex + 1;
    const isLastSection = nextSectionIndex >= sections.length;

    logger.info(
      {
        chapter: currentChapter.title,
        section: currentSection.title,
        nextSectionIndex,
        isLastSection,
        generationId: state.generationId,
      },
      'Section expansion completed and saved to database'
    );

    // 如果还有未展开的 section，继续 expanding
    if (!isLastSection) {
      return {
        currentSectionIndex: nextSectionIndex,
      };
    }

    // 所有 sections 展开完成，进入 merging 阶段
    return {
      writingPhase: 'merging' as WritingPhase,
    };
  } catch (error) {
    logger.error(
      {
        err: error,
        chapterIndex: state.currentChapterIndex,
        sectionIndex: state.currentSectionIndex,
        generationId: state.generationId,
      },
      'Expand section failed'
    );
    throw error;
  }
}

/**
 * 合并所有 sections 为完整章节内容
 * 从数据库读取所有已完成的sections，合并后保存到chapter表
 */
export async function mergeSections(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  const chapters = await getPrismaContext().chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  const currentChapter = chapters[state.currentChapterIndex];

  logger.info(
    {
      chapter: currentChapter.title,
      generationId: state.generationId,
    },
    'Merging sections into chapter'
  );

  try {
    // 读取该章节的所有 sections
    const allSections = await getPrismaContext().section.findMany({
      where: { chapterId: currentChapter.id },
      orderBy: { order: 'asc' },
    });

    if (allSections.length === 0) {
      throw new Error(`No sections found for chapter ${currentChapter.id}`);
    }

    // 检查所有 sections 是否都已完成
    const incompleteSections = allSections.filter(
      (s) => s.status !== SectionStatus.COMPLETED
    );
    if (incompleteSections.length > 0) {
      throw new Error(
        `Found ${incompleteSections.length} incomplete section(s) for chapter ${currentChapter.id}`
      );
    }

    // 检查所有 section 内容是否达到最低长度要求
    for (const section of allSections) {
      const minLength = getMinSectionLength(section.targetLength);
      const sectionContentLength = (section.content || '').length;
      if (sectionContentLength < minLength) {
        logger.warn(
          {
            section: section.title,
            contentLength: sectionContentLength,
            minLength,
            targetLength: section.targetLength,
          },
          'Section content is below minimum length before merge'
        );
        throw new Error(
          `Section "${section.title}" content too short (${sectionContentLength} < ${minLength})`
        );
      }
    }

    // 合并所有 sections 的内容
    const sectionContents: string[] = [];

    for (const section of allSections) {
      if (section.content) {
        // 添加 section 标题和内容
        sectionContents.push(`## ${section.title}\n\n${section.content}`);
      }
    }

    const mergedContent = sectionContents.join('\n\n');

    if (mergedContent.length < 200) {
      logger.warn(
        { contentLength: mergedContent.length },
        'Merged chapter content is too short'
      );
      throw new Error('Merged chapter content is too short');
    }

    // 保存到数据库
    await getPrismaContext().chapter.update({
      where: { id: currentChapter.id },
      data: {
        aiGenerationStatus: ChapterAIGenerationStatus.VALIDATING,
      },
    });

    const nextChapterIndex = state.currentChapterIndex + 1;
    const isLastChapter = nextChapterIndex >= chapters.length;

    logger.info(
      {
        chapter: currentChapter.title,
        mergedContentLength: mergedContent.length,
        nextChapterIndex,
        isLastChapter,
        generationId: state.generationId,
      },
      'Sections merged, chapter status set to VALIDATING, moving to auto-validation'
    );

    // 返回自动校验阶段，由 validatorNode 进行单章校验后再进入人工审核
    return {
      status: GenerationStatus.VALIDATING,
      writingPhase: 'validatingChapter' as WritingPhase,
      currentSectionIndex: undefined,
    };
  } catch (error) {
    logger.error(
      {
        err: error,
        chapterIndex: state.currentChapterIndex,
        generationId: state.generationId,
      },
      'Merge sections failed'
    );
    throw error;
  }
}
