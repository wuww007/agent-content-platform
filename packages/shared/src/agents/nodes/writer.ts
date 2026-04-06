import { createAnthropicClient } from '../../core/anthropic-client.js';
import { writeChapterPrompt } from '../prompts/writer.js';
import { TutorialGenState, ChapterContent } from '../state.js';
import { logger } from '../../core/logger.js';

const model = createAnthropicClient({ temperature: 0.4 });

export function shouldContinueWriting(state: TutorialGenState): 'write' | 'validate' {
  if (state.currentChapterIndex < state.outline.length) {
    return 'write';
  }
  return 'validate';
}

export async function writerNode(state: TutorialGenState): Promise<Partial<TutorialGenState>> {
  const currentOutline = state.outline[state.currentChapterIndex];
  logger.info(
    { chapter: currentOutline?.title, index: state.currentChapterIndex },
    'Starting writer node'
  );

  if (!currentOutline) {
    throw new Error('No outline found for current chapter index');
  }

  try {
    const prompt = writeChapterPrompt(currentOutline, state.searchResults);
    const response = await model.invoke(prompt);
    const content = response.content as string;

    let chapter: ChapterContent | null = null;
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        chapter = {
          order: currentOutline.order,
          title: parsed.title || currentOutline.title,
          content: parsed.content || '',
          codeBlocks: parsed.codeBlocks || [],
        };
      }
    } catch (e) {
      logger.error({ error: e, content }, 'Failed to parse chapter content');
      throw new Error('Failed to generate valid chapter content');
    }

    if (!chapter) {
      throw new Error('Failed to generate chapter content');
    }

    const updatedChapters = [...state.chapters, chapter];
    const nextIndex = state.currentChapterIndex + 1;

    logger.info(
      { chapter: chapter.title, nextIndex },
      'Chapter writing completed'
    );

    return {
      chapters: updatedChapters,
      currentChapterIndex: nextIndex,
    };
  } catch (error) {
    logger.error({ error, chapterIndex: state.currentChapterIndex }, 'Writer node failed');
    throw error;
  }
}
