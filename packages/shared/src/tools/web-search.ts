import { logger } from '../core/logger.js';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchQuery {
  query: string;
  category?: 'general' | 'scholar' | 'news' | 'official' | 'community';
}

interface BingSearchResponse {
  webPages?: {
    value: Array<{
      name: string;
      url: string;
      snippet: string;
    }>;
  };
  webSearchUrl?: string;
}

async function fetchBingWithRetry(
  query: string,
  apiKey: string,
  maxRetries = 2
): Promise<BingSearchResponse | null> {
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        const delay = 500 * attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }

      const url = new URL('https://api.bing.microsoft.com/v7.0/search');
      url.searchParams.set('q', query);
      url.searchParams.set('mkt', 'zh-CN');
      url.searchParams.set('count', '10');

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Ocp-Apim-Subscription-Key': apiKey,
          'Accept': 'application/json',
        },
      });

      if (response.status === 401) {
        throw new Error('Bing API authentication failed. Check your API key.');
      }

      if (response.status === 429) {
        throw new Error('Bing API rate limit exceeded.');
      }

      if (!response.ok) {
        logger.warn({ query, status: response.status }, 'Bing API request failed');
        continue;
      }

      return await response.json() as BingSearchResponse;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      logger.warn({ query, attempt, err: lastError }, 'Bing search attempt failed');
    }
  }

  logger.error({ query, err: lastError }, 'Bing search failed after retries');
  return null;
}

export async function webSearch(queries: SearchQuery[]): Promise<SearchResult[]> {
  const apiKey = process.env.BING_API_KEY;

  if (!apiKey) {
    logger.error('BING_API_KEY environment variable is not set');
    return [];
  }

  const results: SearchResult[] = [];

  for (const { query } of queries) {
    try {
      const data = await fetchBingWithRetry(query, apiKey);

      if (!data || !data.webPages?.value) {
        logger.warn({ query }, 'Bing search returned no results');
        continue;
      }

      for (const item of data.webPages.value.slice(0, 5)) {
        if (item.url && item.name) {
          results.push({
            title: item.name,
            url: item.url,
            snippet: item.snippet || '',
          });
        }
      }

      logger.info(
        { query, resultCount: data.webPages.value.length },
        'Bing search completed'
      );
    } catch (error) {
      logger.error({ err: error, query }, 'Bing search error');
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
