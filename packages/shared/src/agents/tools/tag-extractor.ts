import { getModel } from '../../core/model-factory.js';
import { extractTextFromContent } from '../utils.js';
import { EXTRACT_TAGS_PROMPT } from '../prompts/material-cache.js';
import { logger } from '../../core/logger.js';

const MAX_TAGS = 5;
const MIN_TAGS = 3;

const STOP_WORDS = new Set([
  'tutorial', 'guide', 'learn', 'best', 'practice', 'examples',
  'how', 'what', 'why', 'using', 'with', 'from', 'for',
  'official', 'documentation', 'site', 'github', 'com',
]);

/**
 * Extract 3-5 searchable tags from a search query string using LLM.
 */
export async function extractTagsFromQuery(query: string): Promise<string[]> {
  const prompt = EXTRACT_TAGS_PROMPT.replace('{query}', query);

  try {
    const response = await (await getModel({ temperature: 0 })).invoke(prompt);
    const content = extractTextFromContent(response.content);

    const jsonMatch = content.match(/\[[\s\S]*?\]/);
    if (!jsonMatch) {
      logger.warn({ query, content }, 'Failed to parse tags, using fallback');
      return fallbackTags(query);
    }

    const tags: unknown[] = JSON.parse(jsonMatch[0]);
    const validTags = tags
      .filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length <= 40)
      .map((t) => t.toLowerCase().trim().replace(/\s+/g, '-'))
      .slice(0, MAX_TAGS);

    if (validTags.length < MIN_TAGS) {
      const fallback = fallbackTags(query);
      const combined = [...validTags, ...fallback].slice(0, MAX_TAGS);
      return combined.length >= MIN_TAGS ? combined : validTags;
    }

    logger.debug({ query, tags: validTags }, 'Extracted tags from query');
    return validTags;
  } catch (err) {
    logger.warn({ err, query }, 'Tag extraction failed, using fallback');
    return fallbackTags(query);
  }
}

/**
 * Simple keyword-based fallback when LLM extraction fails.
 */
export function fallbackTags(query: string): string[] {
  const lower = query.toLowerCase();

  const knownTech = [
    'react', 'vue', 'angular', 'typescript', 'javascript', 'node.js',
    'python', 'go', 'rust', 'docker', 'kubernetes', 'postgresql', 'redis',
    'graphql', 'rest-api', 'authentication', 'tailwind', 'next.js',
  ];

  const matched = knownTech.filter((tech) => lower.includes(tech));
  if (matched.length >= 2) return matched.slice(0, MAX_TAGS);

  const words = query.match(/\b[a-zA-Z][a-zA-Z0-9.-]{2,}\b/g) || [];
  const significant = words
    .filter((w) => !STOP_WORDS.has(w.toLowerCase()))
    .slice(0, MAX_TAGS);

  return significant.length >= MIN_TAGS ? significant : words.slice(0, MIN_TAGS);
}
