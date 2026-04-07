import { createAnthropicClient } from '../../core/anthropic-client.js';
import { createOutlinePrompt } from '../prompts/planner.js';
import { TutorialGenState, ChapterOutline } from '../state.js';
import { logger } from '../../core/logger.js';

const model = createAnthropicClient({ temperature: 0.3, maxTokens: 4096 });

export async function plannerNode(state: TutorialGenState): Promise<Partial<TutorialGenState>> {
  logger.info({ topic: state.topic }, 'Starting planner node');

  try {
    const prompt = createOutlinePrompt(state.topic, state.searchResults);
    const response = await model.invoke(prompt);
    const content = response.content as string;

    let outline: ChapterOutline[] = [];
    try {
      // Try to extract JSON from markdown code block first
      const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
      const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        outline = parsed.chapters || [];
      }
    } catch (e) {
      logger.error({ err: e, content }, 'Failed to parse outline');
      throw new Error('Failed to generate valid outline');
    }

    logger.info({ chapterCount: outline.length }, 'Planning completed');

    return {
      outline,
    };
  } catch (error) {
    logger.error({ err: error }, 'Planner node failed');
    throw error;
  }
}
