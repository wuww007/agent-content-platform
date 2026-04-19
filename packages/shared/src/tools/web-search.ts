import { logger } from '../core/logger.js';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchQuery {
  query: string;
  /**
   * Search category hint. Note: not yet wired to Serper params (Serper does not
   * expose category filtering natively). Accepted for interface compatibility.
   */
  category?: 'general' | 'scholar' | 'news' | 'official' | 'community';
}

interface SerperSearchResponse {
  searchParameters?: { q: string };
  organic?: Array<{
    title: string;
    link: string;
    snippet: string;
  }>;
}

async function fetchSerperWithRetry(
  query: string,
  apiKey: string,
  maxRetries = 2
): Promise<SerperSearchResponse | null> {
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        const delay = 500 * attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }

      const response = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
          'X-API-KEY': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ q: query, num: 10 }),
      });

      if (response.status === 401) {
        logger.error({ query }, 'Serper API authentication failed. Check your API key.');
        return null;
      }

      if (response.status === 429) {
        logger.warn({ query }, 'Serper API rate limit exceeded.');
        continue;
      }

      if (!response.ok) {
        logger.warn({ query, status: response.status }, 'Serper API request failed');
        continue;
      }

      return await response.json() as SerperSearchResponse;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      logger.warn({ query, attempt, err: lastError }, 'Serper search attempt failed');
    }
  }

  logger.error({ query, err: lastError }, 'Serper search failed after retries');
  return null;
}

export async function webSearch(queries: SearchQuery[]): Promise<SearchResult[]> {
  const apiKey = process.env.SERPER_API_KEY;

  if (!apiKey) {
    logger.error('SERPER_API_KEY environment variable is not set');
    return [];
  }

  const results: SearchResult[] = [];

  for (const { query } of queries) {
    try {
      const data = await fetchSerperWithRetry(query, apiKey);

      if (!data || !data.organic) {
        logger.warn({ query }, 'Serper search returned no results');
        continue;
      }

      for (const item of data.organic.slice(0, 5)) {
        if (item.link && item.title) {
          results.push({
            title: item.title,
            url: item.link,
            snippet: item.snippet || '',
          });
        }
      }

      logger.info(
        { query, resultCount: data.organic.length },
        'Serper search completed'
      );
    } catch (error) {
      logger.error({ err: error, query }, 'Serper search error');
    }
  }

  // deduplicate by URL
  const seen = new Set<string>();
  return results.filter((r) => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });
}
