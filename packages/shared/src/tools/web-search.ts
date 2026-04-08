import { config } from '../core/config.js';
import { logger } from '../core/logger.js';
import { z } from 'zod';

const serperResponseSchema = z.object({
  organic: z.array(z.object({
    title: z.string(),
    link: z.string(),
    snippet: z.string(),
  })).optional(),
});

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchQuery {
  query: string;
  category?: 'general' | 'scholar' | 'news' | 'official' | 'community';
}

export async function webSearch(queries: SearchQuery[]): Promise<SearchResult[]> {
  const results: SearchResult[] = [];

  for (const { query, category = 'general' } of queries) {
    try {
      const response = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
          'X-API-KEY': config.serper.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q: query,
          num: 10,
        }),
      });

      if (!response.ok) {
        logger.warn({ query, status: response.status }, 'Search request failed');
        continue;
      }

      const rawData = await response.json();
      const data = serperResponseSchema.parse(rawData);

      const organic = data.organic || [];
      for (const item of organic.slice(0, 5)) {
        results.push({
          title: item.title,
          url: item.link,
          snippet: item.snippet,
        });
      }
    } catch (error) {
      logger.error({ err: error, query }, 'Search error');
    }
  }

  // 去重
  const seen = new Set<string>();
  return results.filter(r => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });
}
