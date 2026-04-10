import { vi } from 'vitest';

// Mock LLM response
export function createLLMMock(response: unknown) {
  return {
    invoke: vi.fn().mockResolvedValue({
      content: typeof response === 'string' ? response : JSON.stringify(response),
    }),
  };
}

// Mock for structured output LLM
export function createStructuredLLMMock<T>(response: T) {
  return {
    invoke: vi.fn().mockResolvedValue(response),
  };
}

// Helper to create mock Anthropic client
export function createMockAnthropicClient(responses: Record<string, unknown> = {}) {
  let callIndex = 0;
  return {
    invoke: vi.fn().mockImplementation((prompt: string) => {
      // Simple pattern matching for different prompts
      if (prompt.includes('search queries') && responses.searchQueries) {
        return Promise.resolve({ content: responses.searchQueries });
      }
      if (prompt.includes('outline') && responses.outline) {
        return Promise.resolve({ content: responses.outline });
      }
      if (prompt.includes('validate') && responses.validation) {
        return Promise.resolve({ content: responses.validation });
      }
      // Default response
      return Promise.resolve({
        content: responses.default || JSON.stringify({}),
      });
    }),
  };
}
