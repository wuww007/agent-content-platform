import { createAnthropicClient } from '../../core/anthropic-client.js';
import { webSearch, SearchQuery } from '../../tools/web-search.js';
import { generateSearchQueriesPrompt } from '../prompts/research.js';
import { TutorialGenState, SearchResult } from '../state.js';
import { logger } from '../../core/logger.js';

const model = createAnthropicClient({ temperature: 0.2 });

export async function researchNode(state: TutorialGenState): Promise<Partial<TutorialGenState>> {
  logger.info({ topic: state.topic }, 'Starting research node');

  try {
    const prompt = generateSearchQueriesPrompt(state.topic, state.targetAudience);
    const response = await model.invoke(prompt);
    const content = response.content as string;

    let queries: string[] = [];
    try {
      // Try to extract JSON from markdown code block first
      const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
      const jsonMatch = jsonContent.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        queries = JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      logger.warn({ err: e, content }, 'Failed to parse search queries, using fallback');
      queries = [
        `${state.topic} tutorial guide`,
        `${state.topic} best practices`,
        `${state.topic} examples`,
      ];
    }

    const searchQueries: SearchQuery[] = queries.map((q) => ({ query: q, category: 'general' }));
    const searchResults: SearchResult[] = await webSearch(searchQueries);

    logger.info({ resultCount: searchResults.length }, 'Research completed');

    return {
      searchResults,
    };
  } catch (error) {
    logger.error({ err: error }, 'Research node failed');
    throw error;
  }
}
