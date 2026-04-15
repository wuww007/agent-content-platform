import { logger } from '../core/logger.js';
import * as cheerio from 'cheerio';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchQuery {
  query: string;
  category?: 'general' | 'scholar' | 'news' | 'official' | 'community';
}

function parseDuckDuckGoHtml(html: string): SearchResult[] {
  const $ = cheerio.load(html);
  const results: SearchResult[] = [];

  // DuckDuckGo HTML results are in .result elements
  $('.result').each((_i, elem) => {
    const $el = $(elem);
    const titleEl = $el.find('.result__a').first();
    const snippetEl = $el.find('.result__snippet').first();

    const title = titleEl.text().trim();
    const rawHref = titleEl.attr('href') || '';
    const snippet = snippetEl.text().trim();

    // DuckDuckGo sometimes uses a redirect URL
    let url = rawHref;
    if (rawHref.startsWith('//duckduckgo.com/l/')) {
      try {
        const parsed = new URL('https:' + rawHref);
        const ud = parsed.searchParams.get('uddg');
        if (ud) {
          url = decodeURIComponent(ud);
        }
      } catch {
        // ignore parsing errors
      }
    }

    if (title && url) {
      results.push({ title, url, snippet });
    }
  });

  return results;
}

async function fetchWithRetry(query: string, maxRetries = 2): Promise<Response> {
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        const delay = 500 * attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }

      const response = await fetch(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
        {
          method: 'GET',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Accept: 'text/html',
          },
        },
      );

      return response;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      logger.warn({ query, attempt, err: lastError }, 'Search fetch attempt failed');
    }
  }

  throw lastError || new Error('Search fetch failed after retries');
}

export async function webSearch(queries: SearchQuery[]): Promise<SearchResult[]> {
  const results: SearchResult[] = [];

  for (const { query } of queries) {
    try {
      const response = await fetchWithRetry(query);

      if (!response.ok) {
        logger.warn({ query, status: response.status }, 'Search request failed');
        continue;
      }

      const html = await response.text();

      // Basic detection of verification / no results pages
      if (
        html.includes('verify') &&
        (html.includes('captcha') || html.includes('robot') || html.includes('challenge'))
      ) {
        logger.warn({ query }, 'Search returned a verification page');
        continue;
      }

      const parsed = parseDuckDuckGoHtml(html);

      if (parsed.length === 0) {
        logger.warn({ query }, 'Search returned no parseable results');
        continue;
      }

      for (const item of parsed.slice(0, 5)) {
        results.push(item);
      }
    } catch (error) {
      logger.error({ err: error, query }, 'Search error');
    }
  }

  // deduplicate
  const seen = new Set<string>();
  return results.filter((r) => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });
}
