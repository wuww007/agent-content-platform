import { createChapterLLM } from '../../core/llm-tools.js';
import { writeChapterPrompt } from '../prompts/writer.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, GenerationStatus, ChapterAIGenerationStatus } from '@prisma/client';
import { chapterContentSchema, ChapterContentOutput } from '../schemas/index.js';

const llm = createChapterLLM();

let prisma: PrismaClient | undefined;

export function setWriterPrisma(client: PrismaClient) {
  prisma = client;
}

export function shouldContinueWriting(state: TutorialGenState): 'write' | 'validate' {
  if (state.status === GenerationStatus.VALIDATING) {
    return 'validate';
  }
  return 'write';
}

export async function writerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!prisma) {
    throw new Error('Prisma client not set. Call setWriterPrisma() before running the graph.');
  }

  const chapters = await prisma.chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  if (chapters.length === 0) {
    throw new Error('No chapters found for this generation');
  }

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

    // withStructuredOutput 直接返回解析后的数据
    const result = await llm.invoke(prompt) as ChapterContentOutput;

    const parsed = chapterContentSchema.safeParse(result);
    if (!parsed.success) {
      logger.error({ error: parsed.error, result }, 'Chapter content validation failed');
      throw new Error(`Invalid chapter format: ${parsed.error.message}`);
    }

    const { content, codeBlocks } = parsed.data;

    if (!content || content.length < 50) {
      logger.warn({ contentLength: content?.length }, 'Generated content is too short');
      throw new Error('Generated chapter content is too short');
    }

    await prisma.chapter.update({
      where: { id: currentChapter.id },
      data: {
        content,
        originalContent: content,
        codeBlocks: codeBlocks as any,
        aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
      },
    });

    const nextIndex = state.currentChapterIndex + 1;

    logger.info(
      { chapter: currentChapter.title, nextIndex, generationId: state.generationId },
      'Chapter writing completed'
    );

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
