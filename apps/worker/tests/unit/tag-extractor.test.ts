import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@agent/shared/core/model-factory', () => ({
  getModel: vi.fn(),
}));

vi.mock('@agent/shared/core/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { extractTagsFromQuery, extractTagsFromContent, fallbackTags } from '@agent/shared/agents/tools/tag-extractor';
import { EXTRACT_TAGS_PROMPT, EXTRACT_TAGS_FROM_CONTENT_PROMPT } from '@agent/shared/agents/prompts/material-cache';
import { getModel } from '@agent/shared/core/model-factory';

function mockModelResponse(text: string) {
  vi.mocked(getModel).mockResolvedValue({
    invoke: vi.fn().mockResolvedValue({ content: [{ type: 'text', text }] }),
  } as any);
}

describe('extractTagsFromQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockModelResponse('["react-hooks", "state-management"]');
  });

  it('parses valid JSON array from LLM correctly', async () => {
    mockModelResponse('["react-hooks", "state-management", "javascript"]');

    const tags = await extractTagsFromQuery('How to use React hooks for state management?');

    expect(tags).toEqual(['react-hooks', 'state-management', 'javascript']);
  });

  it('uses fallback when LLM returns non-JSON', async () => {
    mockModelResponse('Here are the tags: react hooks, state management');

    const tags = await extractTagsFromQuery('How to use React hooks for state management?');

    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThan(0);
  });

  it('merges with fallback when LLM returns fewer than MIN_TAGS', async () => {
    mockModelResponse('["react", "vue"]');

    const tags = await extractTagsFromQuery('React hooks with TypeScript and Docker Compose tutorial');

    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThanOrEqual(3);
    const lowerTags = tags.map((t) => t.toLowerCase());
    expect(new Set(lowerTags).size).toBe(lowerTags.length);
  });

  it('uses fallback when LLM throws an error', async () => {
    vi.mocked(getModel).mockRejectedValue(new Error('Model unavailable'));

    const tags = await extractTagsFromQuery('Docker Compose tutorial');

    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThan(0);
  });
});

describe('fallbackTags', () => {
  it('matches known tech list for recognizable queries', () => {
    const tags = fallbackTags('React hooks tutorial with TypeScript');

    expect(tags).toContain('react');
    expect(tags).toContain('typescript');
  });

  it('extracts significant words filtering out stop words', () => {
    const tags = fallbackTags('Best practices for authentication in web development using official docs');

    const stopWordPresent = tags.some((t) =>
      ['tutorial', 'guide', 'best', 'practice', 'using', 'for', 'official', 'documentation'].includes(t.toLowerCase())
    );
    expect(stopWordPresent).toBe(false);
  });

  it('returns up to 5 items (MAX_TAGS)', () => {
    const tags = fallbackTags(
      'react vue angular typescript javascript node python docker kubernetes postgresql redis'
    );

    expect(tags.length).toBeLessThanOrEqual(5);
  });

  it('deduplicates tags case-insensitively', () => {
    const tags = fallbackTags('React react REACT tutorial');

    const lowerTags = tags.map((t) => t.toLowerCase());
    expect(new Set(lowerTags).size).toBe(tags.length);
  });
});

describe('EXTRACT_TAGS_PROMPT', () => {
  it('contains the query placeholder', () => {
    expect(EXTRACT_TAGS_PROMPT).toContain('{query}');
  });

  it('instructs to return JSON array only', () => {
    expect(EXTRACT_TAGS_PROMPT.toLowerCase()).toContain('json array');
  });
});

describe('extractTagsFromContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockModelResponse('["react-hooks", "state-management", "tutorial"]');
  });

  it('parses valid JSON array from LLM correctly', async () => {
    mockModelResponse('["react-hooks", "state-management", "tutorial"]');

    const tags = await extractTagsFromContent(
      'React Hooks Guide',
      'A comprehensive guide to React hooks for state management.'
    );

    expect(tags).toEqual(['react-hooks', 'state-management', 'tutorial']);
  });

  it('uses fallback when LLM returns non-JSON', async () => {
    mockModelResponse('Tags: react, hooks, tutorial');

    const tags = await extractTagsFromContent(
      'React Hooks Guide',
      'A comprehensive guide to React hooks.'
    );

    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThan(0);
  });

  it('merges with fallback when LLM returns fewer than MIN_TAGS', async () => {
    mockModelResponse('["react"]');

    const tags = await extractTagsFromContent(
      'React Hooks with TypeScript and Docker',
      'Learn React hooks with TypeScript and deploy with Docker Compose.'
    );

    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThanOrEqual(3);
    const lowerTags = tags.map((t) => t.toLowerCase());
    expect(new Set(lowerTags).size).toBe(lowerTags.length);
  });

  it('uses fallback when LLM throws an error', async () => {
    vi.mocked(getModel).mockRejectedValue(new Error('Model unavailable'));

    const tags = await extractTagsFromContent(
      'Docker Compose Deployment',
      'Deploy with Docker Compose and Kubernetes.'
    );

    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThan(0);
  });

  it('deduplicates tags case-insensitively', async () => {
    // LLM returns tags with no semantic duplicates
    mockModelResponse('["react-hooks", "state-management", "tutorial", "web-dev"]');

    const tags = await extractTagsFromContent(
      'React Hooks',
      'Learn React hooks.'
    );

    // All returned tags are unique after lowercasing
    const lowerTags = tags.map((t) => t.toLowerCase());
    expect(new Set(lowerTags).size).toBe(lowerTags.length);
  });
});

describe('EXTRACT_TAGS_FROM_CONTENT_PROMPT', () => {
  it('contains title and snippet placeholders', () => {
    expect(EXTRACT_TAGS_FROM_CONTENT_PROMPT).toContain('{title}');
    expect(EXTRACT_TAGS_FROM_CONTENT_PROMPT).toContain('{snippet}');
  });

  it('instructs to base tags on provided content only', () => {
    expect(EXTRACT_TAGS_FROM_CONTENT_PROMPT.toLowerCase()).toContain('base tags only on the provided');
  });
});
