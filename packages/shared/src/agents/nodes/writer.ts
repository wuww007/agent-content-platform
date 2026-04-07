import { createAnthropicClient } from '../../core/anthropic-client.js';
import { writeChapterPrompt } from '../prompts/writer.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, GenerationStatus, ChapterAIGenerationStatus } from '@prisma/client';

const model = createAnthropicClient({ temperature: 0.4, maxTokens: 1500 });

// 声明 prisma 变量类型
let prisma: PrismaClient | undefined;

export function setWriterPrisma(client: PrismaClient) {
  prisma = client;
}

export function shouldContinueWriting(state: TutorialGenState): 'write' | 'validate' {
  // 如果状态已经是 VALIDATING，说明所有章节已完成
  if (state.status === GenerationStatus.VALIDATING) {
    return 'validate';
  }
  return 'write';
}

interface CodeBlock {
  language: string;
  code: string;
  description: string;
}

export async function writerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!prisma) {
    throw new Error('Prisma client not set. Call setWriterPrisma() before running the graph.');
  }

  // 获取所有章节
  const chapters = await prisma.chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  if (chapters.length === 0) {
    throw new Error('No chapters found for this generation');
  }

  // 检查是否已完成所有章节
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
    { chapter: currentChapter.title, index: state.currentChapterIndex, generationId: state.generationId },
    'Starting writer node for chapter'
  );

  // 幂等性检查：如果章节已有内容，跳过写入
  if (currentChapter.content && currentChapter.content.length > 0) {
    logger.info(
      { chapter: currentChapter.title, index: state.currentChapterIndex, generationId: state.generationId },
      'Chapter already has content, skipping write'
    );
    const nextIndex = state.currentChapterIndex + 1;
    if (nextIndex >= chapters.length) {
      return {
        currentChapterIndex: nextIndex,
        status: GenerationStatus.VALIDATING,
      };
    }
    return {
      currentChapterIndex: nextIndex,
    };
  }

  // 获取搜索结果用于上下文
  const searchResults = await prisma.searchResult.findMany({
    where: { generationId: state.generationId },
    select: { title: true, url: true, snippet: true },
  });

  try {
    const prompt = writeChapterPrompt(
      {
        order: currentChapter.order,
        title: currentChapter.title,
        description: currentChapter.outlineDescription || '',
        keyPoints: (currentChapter.keyPoints as string[]) || [],
      },
      searchResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }))
    );

    const response = await model.invoke(prompt);
    const content = response.content as string;

    // 解析 AI 返回的内容
    let chapterContent: string = '';
    let codeBlocks: CodeBlock[] = [];

    try {
      // Clean content - remove BOM and normalize
      let cleanContent = content.replace(/^\uFEFF/, '').trim();

      // Try to extract JSON from markdown code block first
      const codeBlockMatch = cleanContent.match(/```(?:json)?\s*([\s\S]*?)```/);
      let jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : cleanContent;

      // Try direct JSON parse first
      let parsed = null;
      try {
        parsed = JSON.parse(jsonContent);
      } catch {
        // If direct parse fails, try finding braces
        const firstBrace = jsonContent.indexOf('{');
        const lastBrace = jsonContent.lastIndexOf('}');

        if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
          let jsonStr = jsonContent.slice(firstBrace, lastBrace + 1);
          // Fix trailing commas
          jsonStr = jsonStr.replace(/,(\s*[}\]])/g, '$1');
          try {
            parsed = JSON.parse(jsonStr);
          } catch (e) {
            logger.debug({ jsonStr: jsonStr.slice(0, 200) }, 'Brace extraction failed');
          }
        }
      }

      if (parsed) {
        chapterContent = parsed.content || '';
        codeBlocks = parsed.codeBlocks || [];
      } else {
        logger.warn({ content: cleanContent.slice(0, 300) }, 'No valid JSON parsed, using fallback');
        chapterContent = cleanContent;
      }
    } catch (e) {
      logger.error({ err: e, content: content.slice(0, 300) }, 'Failed to parse chapter content');
      chapterContent = content;
    }

    // 更新 Chapter 记录
    await prisma.chapter.update({
      where: { id: currentChapter.id },
      data: {
        content: chapterContent,
        originalContent: chapterContent,
        codeBlocks: codeBlocks as any,
        aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
      },
    });

    const nextIndex = state.currentChapterIndex + 1;

    logger.info(
      { chapter: currentChapter.title, nextIndex, generationId: state.generationId },
      'Chapter writing completed'
    );

    // 如果还有更多章节，继续写；否则进入验证阶段
    if (nextIndex >= chapters.length) {
      return {
        currentChapterIndex: nextIndex,
        status: GenerationStatus.VALIDATING,
      };
    }

    return {
      currentChapterIndex: nextIndex,
    };
  } catch (error) {
    logger.error(
      { err: error, chapterIndex: state.currentChapterIndex, generationId: state.generationId },
      'Writer node failed'
    );
    if (error instanceof Error) {
      throw new Error(
        `Writer node failed for chapter ${state.currentChapterIndex}: ${error.message}`
      );
    }
    throw error;
  }
}
