import { createAnthropicClient } from '../../core/anthropic-client.js';
import { createOutlinePrompt } from '../prompts/planner.js';
import { TutorialGenState, ChapterOutline } from '../state.js';
import { logger } from '../../core/logger.js';

const model = createAnthropicClient({ temperature: 0.3 });

export async function plannerNode(state: TutorialGenState): Promise<Partial<TutorialGenState>> {
  logger.info({ topic: state.topic }, 'Starting planner node');

  try {
    const prompt = createOutlinePrompt(state.topic, state.searchResults);
    const response = await model.invoke(prompt);
    const content = response.content as string;

    let outline: ChapterOutline[] = [];
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        outline = parsed.chapters || [];
      }
    } catch (e) {
      logger.error({ error: e, content }, 'Failed to parse outline');
      throw new Error('Failed to generate valid outline');
    }

    logger.info({ chapterCount: outline.length }, 'Planning completed');

    return {
      outline,
    };
  } catch (error) {
    logger.error({ error }, 'Planner node failed');
    throw error;
  }
}
