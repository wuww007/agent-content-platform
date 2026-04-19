import { getModel } from '../../core/model-factory.js';
import { extractTextFromContent } from '../utils.js';
import { EXTRACT_TAGS_PROMPT, EXTRACT_TAGS_FROM_CONTENT_PROMPT } from '../prompts/material-cache.js';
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
  // Defensive: ensure query is always a string before any processing
  const queryStr = typeof query === 'string' ? query : String(query);

  const prompt = EXTRACT_TAGS_PROMPT.replace('{query}', queryStr);

  try {
    const response = await (await getModel({ temperature: 0 })).invoke(prompt);
    const content = extractTextFromContent(response.content);

    const jsonMatch = content.match(/\[[\s\S]*?\]/);
    if (!jsonMatch) {
      logger.warn({ query: queryStr, content }, 'Failed to parse tags, using fallback');
      return fallbackTags(queryStr);
    }

    const tags: unknown[] = JSON.parse(jsonMatch[0]);
    const validTags = tags
      .filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length <= 40)
      .map((t) => t.toLowerCase().trim().replace(/\s+/g, '-'))
      .slice(0, MAX_TAGS);

    if (validTags.length < MIN_TAGS) {
      const fallback = fallbackTags(queryStr);
      const combined = deduplicateTags([...validTags, ...fallback]).slice(0, MAX_TAGS);
      return combined.length > 0 ? combined : validTags;
    }

    logger.debug({ query: queryStr, tags: validTags }, 'Extracted tags from query');
    return validTags;
  } catch (err) {
    logger.warn({ err, query: queryStr }, 'Tag extraction failed, using fallback');
    return fallbackTags(queryStr);
  }
}

/**
 * Extract 3-5 searchable tags from actual material content (title + snippet).
 * Tags reflect what the material actually covers, enabling accurate cache matching.
 */
export async function extractTagsFromContent(
  title: string,
  snippet: string
): Promise<string[]> {
  const titleStr = typeof title === 'string' ? title.trim() : String(title);
  const snippetStr = typeof snippet === 'string' ? snippet.trim() : String(snippet);

  const prompt = EXTRACT_TAGS_FROM_CONTENT_PROMPT
    .replace('{title}', titleStr)
    .replace('{snippet}', snippetStr.slice(0, 500)); // truncate snippet to avoid excessive token usage

  try {
    const response = await (await getModel({ temperature: 0 })).invoke(prompt);
    const content = extractTextFromContent(response.content);

    const jsonMatch = content.match(/\[[\s\S]*?\]/);
    if (!jsonMatch) {
      logger.warn({ title: titleStr }, 'Failed to parse content tags, using fallback');
      return fallbackTags(`${titleStr} ${snippetStr}`);
    }

    const tags: unknown[] = JSON.parse(jsonMatch[0]);
    const validTags = tags
      .filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length <= 40)
      .map((t) => t.toLowerCase().trim().replace(/\s+/g, '-'))
      .slice(0, MAX_TAGS);

    if (validTags.length < MIN_TAGS) {
      const fallback = fallbackTags(`${titleStr} ${snippetStr}`);
      const combined = deduplicateTags([...validTags, ...fallback]).slice(0, MAX_TAGS);
      return combined.length > 0 ? combined : validTags;
    }

    logger.debug({ title: titleStr, tags: validTags }, 'Extracted tags from content');
    return validTags;
  } catch (err) {
    logger.warn({ err, title: titleStr }, 'Content tag extraction failed, using fallback');
    return fallbackTags(`${titleStr} ${snippetStr}`);
  }
}

/**
 * Deduplicate tags case-insensitively while preserving first-seen order.
 */
function deduplicateTags(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags.filter((t) => {
    const lo = t.toLowerCase();
    if (seen.has(lo)) return false;
    seen.add(lo);
    return true;
  });
}

/**
 * Simple keyword-based fallback when LLM extraction fails.
 */
export function fallbackTags(query: string): string[] {
  const queryStr = typeof query === 'string' ? query : String(query);
  const normalized = queryStr.toLowerCase().replace(/\./g, '');

  const knownTech = [
    'react', 'vue', 'angular', 'typescript', 'javascript', 'nodejs',
    'python', 'go', 'rust', 'docker', 'kubernetes', 'postgresql', 'redis',
    'graphql', 'rest-api', 'authentication', 'tailwind', 'nextjs',
  ];

  const matched = knownTech.filter((tech) => normalized.includes(tech));
  if (matched.length >= 2) return matched.slice(0, MAX_TAGS);

  const words = queryStr.match(/\b[a-zA-Z][a-zA-Z0-9.-]{2,}\b/g) || [];
  const significant = deduplicateTags(
    words.filter((w) => !STOP_WORDS.has(w.toLowerCase()))
  ).slice(0, MAX_TAGS);

  return significant.length >= MIN_TAGS ? significant : deduplicateTags(words).slice(0, MIN_TAGS);
}
