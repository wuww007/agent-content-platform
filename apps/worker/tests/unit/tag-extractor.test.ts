import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock before importing the module under test — must match exact import specifiers
vi.mock('@agent/shared/core/model-factory', () => ({
  getModel: vi.fn(),
}));

vi.mock('@agent/shared/core/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { extractTagsFromQuery, fallbackTags } from '@agent/shared/agents/tools/tag-extractor';
import { EXTRACT_TAGS_PROMPT } from '@agent/shared/agents/prompts/material-cache';
import { getModel } from '@agent/shared/core/model-factory';

function mockModelResponse(text: string) {
  vi.mocked(getModel).mockResolvedValue({
    invoke: vi.fn().mockResolvedValue({ content: [{ type: 'text', text }] }),
  } as any);
}

describe('extractTagsFromQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset to default mock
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

    // Should fall back to keyword extraction since JSON parse fails
    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThan(0);
  });

  it('merges with fallback when LLM returns fewer than MIN_TAGS', async () => {
    // Only 2 tags from LLM, need 3 minimum
    mockModelResponse('["react", "vue"]');

    // Use a richer query so fallback can supplement
    const tags = await extractTagsFromQuery('React hooks with TypeScript and Docker Compose tutorial');

    expect(Array.isArray(tags)).toBe(true);
    expect(tags.length).toBeGreaterThanOrEqual(3);
    // No duplicates after merge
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

    // Should not include stop words like 'tutorial', 'guide', 'best', 'practice', 'using', 'for'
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
