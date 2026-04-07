import {
  createChapterLLM,
  createSectionsOutlineLLM,
  createSectionContentLLM,
} from '../../core/llm-tools.js';
import {
  generateSectionsPrompt,
  expandSectionPrompt,
} from '../prompts/writer.js';
import { TutorialGenState, WritingPhase } from '../state.js';
import { logger } from '../../core/logger.js';
import {
  PrismaClient,
  GenerationStatus,
  ChapterAIGenerationStatus,
  SectionStatus,
} from '@prisma/client';
import {
  chapterSectionsOutlineSchema,
  sectionContentSchema,
  ChapterSectionsOutline,
  SectionContent,
  CodeBlock,
} from '../schemas/index.js';

const chapterLLM = createChapterLLM();
const sectionsOutlineLLM = createSectionsOutlineLLM();
const sectionContentLLM = createSectionContentLLM();

let prisma: PrismaClient | undefined;

export function setWriterPrisma(client: PrismaClient) {
  prisma = client;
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
): 'outline' | 'expanding' | 'merging' | 'write' | 'validate' {
  // 如果已进入验证阶段
  if (state.status === GenerationStatus.VALIDATING) {
    return 'validate';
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

  // 没有 phase 时，继续标准写作流程
  return 'write';
}

/**
 * 主路由函数 - 根据 writingPhase 分发到不同的处理逻辑
 */
export async function writerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!prisma) {
    throw new Error(
      'Prisma client not set. Call setWriterPrisma() before running the graph.'
    );
  }

  const chapters = await prisma.chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  if (chapters.length === 0) {
    throw new Error('No chapters found for this generation');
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

  logger.info(
    {
      chapter: currentChapter.title,
      index: state.currentChapterIndex,
      generationId: state.generationId,
      phase: state.writingPhase || 'none',
    },
    'Writer node routing'
  );

  // 幂等性检查：如果本章已有内容，跳过
  if (currentChapter.content && currentChapter.content.length > 0) {
    logger.info(
      {
        chapter: currentChapter.title,
        index: state.currentChapterIndex,
        generationId: state.generationId,
      },
      'Chapter already has content, skipping write'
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
  if (!prisma) {
    throw new Error('Prisma client not set');
  }

  const chapters = await prisma.chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  const currentChapter = chapters[state.currentChapterIndex];

  // 幂等性检查：如果已有sections，直接进入expanding阶段
  const existingSections = await prisma.section.findMany({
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

  // 获取搜索结果
  const searchResults = await prisma.searchResult.findMany({
    where: { generationId: state.generationId },
    select: { title: true, url: true, snippet: true },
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
    await prisma.section.createMany({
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
  if (!prisma) {
    throw new Error('Prisma client not set');
  }

  if (state.currentSectionIndex === undefined) {
    throw new Error('No currentSectionIndex found in state');
  }

  const chapters = await prisma.chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  const currentChapter = chapters[state.currentChapterIndex];

  // 从数据库读取当前章节的所有sections
  const sections = await prisma.section.findMany({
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

  logger.info(
    {
      chapter: currentChapter.title,
      section: currentSection.title,
      sectionIndex: state.currentSectionIndex,
      totalSections: sections.length,
      generationId: state.generationId,
    },
    'Expanding section'
  );

  // 更新status为EXPANDING
  await prisma.section.update({
    where: { id: currentSection.id },
    data: { status: SectionStatus.EXPANDING },
  });

  // 获取搜索结果
  const searchResults = await prisma.searchResult.findMany({
    where: { generationId: state.generationId },
    select: { title: true, url: true, snippet: true },
  });

  // 构建上下文：前面已展开的 sections 的摘要
  // 从数据库读取已完成的sections作为上下文
  const completedSections = await prisma.section.findMany({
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
    const prompt = expandSectionPrompt(
      {
        id: currentSection.id,
        title: currentSection.title,
        keyPoints: currentSection.keyPoints as string[],
        targetLength: currentSection.targetLength,
      },
      contextSections,
      searchResults.map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
      }))
    );

    // 调用 LLM 展开 section
    const result = (await sectionContentLLM.invoke(prompt)) as SectionContent;

    const parsed = sectionContentSchema.safeParse(result);
    if (!parsed.success) {
      logger.error(
        { error: parsed.error, result },
        'Section content validation failed'
      );
      throw new Error(`Invalid section format: ${parsed.error.message}`);
    }

    const { content, codeBlocks } = parsed.data;

    if (!content || content.length < 100) {
      logger.warn(
        { contentLength: content?.length, section: currentSection.title },
        'Generated section content is too short'
      );
      throw new Error('Generated section content is too short');
    }

    // 更新数据库中的section内容
    await prisma.section.update({
      where: { id: currentSection.id },
      data: {
        content,
        codeBlocks: codeBlocks || [],
        status: SectionStatus.COMPLETED,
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
  if (!prisma) {
    throw new Error('Prisma client not set');
  }

  const chapters = await prisma.chapter.findMany({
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
    // 从数据库读取所有已完成的sections
    const sections = await prisma.section.findMany({
      where: {
        chapterId: currentChapter.id,
        status: SectionStatus.COMPLETED,
      },
      orderBy: { order: 'asc' },
    });

    if (sections.length === 0) {
      throw new Error(`No completed sections found for chapter ${currentChapter.id}`);
    }

    // 合并所有 sections 的内容
    const sectionContents: string[] = [];
    const allCodeBlocks: CodeBlock[] = [];

    for (const section of sections) {
      if (section.content) {
        // 添加 section 标题和内容
        sectionContents.push(`## ${section.title}\n\n${section.content}`);
      }
      if (section.codeBlocks && (section.codeBlocks as CodeBlock[]).length > 0) {
        allCodeBlocks.push(...(section.codeBlocks as CodeBlock[]));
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
    await prisma.chapter.update({
      where: { id: currentChapter.id },
      data: {
        content: mergedContent,
        originalContent: mergedContent,
        codeBlocks: allCodeBlocks as any,
        aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
      },
    });

    const nextChapterIndex = state.currentChapterIndex + 1;
    const isLastChapter = nextChapterIndex >= chapters.length;

    logger.info(
      {
        chapter: currentChapter.title,
        contentLength: mergedContent.length,
        codeBlockCount: allCodeBlocks.length,
        nextChapterIndex,
        isLastChapter,
        generationId: state.generationId,
      },
      'Chapter merged and saved'
    );

    // 返回状态，准备处理下一章或进入验证
    return {
      writingPhase: undefined,
      currentSectionIndex: undefined,
      currentChapterIndex: nextChapterIndex,
      status: isLastChapter ? GenerationStatus.VALIDATING : state.status,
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
