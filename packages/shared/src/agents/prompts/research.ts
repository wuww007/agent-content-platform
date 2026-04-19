/**
 * Prompt templates for the research phase.
 * Note: Search results may be served from shared materials cache before web search is called.
 * See: material-cache.ts (cache lookup) and tag-extractor.ts (tag extraction).
 */
export function generateSearchQueriesPrompt(topic: string, targetAudience: string): string {
  return `You are a research assistant helping to create a comprehensive tutorial on "${topic}" for ${targetAudience}.

Generate 3-5 search queries that will help gather the most relevant and up-to-date information.
Consider:
1. Core concepts and fundamentals
2. Latest developments and best practices
3. Common pitfalls and how to avoid them
4. Practical implementation guides

Return your response as a JSON array of strings, for example:
["query 1", "query 2", "query 3"]`;
}
