import { createAnthropicClient } from '../../core/anthropic-client.js';
import { writeChapterPrompt } from '../prompts/writer.js';
import { TutorialGenState, ChapterContent } from '../state.js';
import { logger } from '../../core/logger.js';

const model = createAnthropicClient({ temperature: 0.4, maxTokens: 1500 });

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

      if (parsed && parsed.title) {
        chapter = {
          order: currentOutline.order,
          title: parsed.title || currentOutline.title,
          content: parsed.content || '',
          codeBlocks: parsed.codeBlocks || [],
        };
      } else {
        logger.warn({ content: cleanContent.slice(0, 300) }, 'No valid JSON parsed, using fallback');
        // Fallback: use raw content
        chapter = {
          order: currentOutline.order,
          title: currentOutline.title,
          content: `## ${currentOutline.title}\n\n${cleanContent.slice(0, 2000)}`,
          codeBlocks: [],
        };
      }
    } catch (e) {
      logger.error({ err: e, content: content.slice(0, 300) }, 'Failed to parse chapter content');
      // Final fallback
      chapter = {
        order: currentOutline.order,
        title: currentOutline.title,
        content: `## ${currentOutline.title}\n\n- ${currentOutline.keyPoints.join('\\n- ')}`,
        codeBlocks: [],
      };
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
    logger.error({ err: error, chapterIndex: state.currentChapterIndex }, 'Writer node failed');
    // 包装错误以保留上下文
    if (error instanceof Error) {
      throw new Error(`Writer node failed for chapter ${state.currentChapterIndex}: ${error.message}`);
    }
    throw error;
  }
}
