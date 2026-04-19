/**
 * Prompt for extracting searchable tags from a search query.
 * Extracts 3-5 concise, lowercase, hyphen-separated tags covering:
 * - technology/framework names
 * - specific features or concepts
 * - use case or domain
 */
export const EXTRACT_TAGS_PROMPT = `Given a search query for an AI tutorial generation system, extract 3-5 concise, searchable tags that describe the topic.

Rules:
- Tags should be lowercase, hyphen-separated (e.g. "react-hooks", "state-management")
- Include technology names (e.g. "docker", "postgresql")
- Include key concepts (e.g. "authentication", "performance-optimization")
- Include the domain/use-case if apparent (e.g. "web-development", "api-design")
- Return ONLY a JSON array of strings, no explanation

Query: "{query}"

Tags:`;

/**
 * Prompt for extracting searchable tags from actual material content (title + snippet).
 * Infers tags from the real content the material covers, not from the search query.
 */
export const EXTRACT_TAGS_FROM_CONTENT_PROMPT = `Given a web search result from an AI tutorial generation system, extract 3-5 concise, searchable tags that describe what this material actually covers.

Rules:
- Tags should be lowercase, hyphen-separated (e.g. "react-hooks", "state-management")
- Include technology names (e.g. "docker", "postgresql")
- Include key concepts (e.g. "authentication", "performance-optimization")
- Include the domain/use-case if apparent (e.g. "web-development", "api-design")
- Base tags ONLY on the provided title and snippet, not on external knowledge
- Return ONLY a JSON array of strings, no explanation

Title: "{title}"
Snippet: "{snippet}"

Tags:`;

/**
 * Prompt for LLM to quickly judge whether cached search results are still relevant
 * for a new search query. Returns a brief yes/no with reasoning.
 */
export const CHECK_RELEVANCE_PROMPT = `You are judging whether cached web search results are still useful for a new query.

Cached results (from query "{cachedQuery}"):
{results}

New query: "{newQuery}"

Consider:
1. Is the topic the same or very similar?
2. Are the cached results from the last few months likely still accurate?
3. Are there any signs the topic has changed significantly (e.g. version jumps, major breaking changes)?

Respond with a JSON object:
{{
  "relevant": true or false,
  "reason": "brief explanation in 1-2 sentences"
}}`;
