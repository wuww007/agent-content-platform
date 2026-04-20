import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getLangSmithClient,
  resetLangSmithClient,
  isLangSmithEnabled,
  withSpan,
  sendFeedback,
} from '../../../src/core/langsmith.js';

const mockCreateFeedback = vi.fn().mockResolvedValue(undefined);

let mockTracingEnabled = true;

vi.mock('../../../src/core/config.js', () => ({
  get config() {
    return {
      langsmith: {
        apiKey: 'test-api-key',
        endpoint: 'https://api.smith.langchain.com',
        project: 'test-project',
        tracingEnabled: mockTracingEnabled,
      },
    };
  },
}));

vi.mock('langsmith', () => ({
  Client: class MockClient {
    createFeedback = mockCreateFeedback;
  },
  RunTree: class MockRunTree {
    id = 'run-123';
    postRun = vi.fn().mockResolvedValue(undefined);
    end = vi.fn();
    patchRun = vi.fn().mockResolvedValue(undefined);
    parent_run = undefined;
  },
}));

describe('LangSmith client', () => {
  beforeEach(() => {
    mockTracingEnabled = true;
    resetLangSmithClient();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns client when tracing is enabled', () => {
    const client = getLangSmithClient();
    expect(client).not.toBeNull();
  });

  it('returns null when tracing is disabled', () => {
    mockTracingEnabled = false;
    resetLangSmithClient();
    const client = getLangSmithClient();
    expect(client).toBeNull();
  });

  it('isLangSmithEnabled returns config value', () => {
    expect(isLangSmithEnabled()).toBe(true);
  });

  it('withSpan executes function and returns result', async () => {
    const result = await withSpan(
      { name: 'test-span', inputs: { foo: 'bar' } },
      async () => {
        return 'success';
      }
    );
    expect(result).toBe('success');
  });

  it('withSpan handles errors and re-throws', async () => {
    await expect(
      withSpan({ name: 'test-span' }, async () => {
        throw new Error('test error');
      })
    ).rejects.toThrow('test error');
  });

  it('sendFeedback calls client when available', async () => {
    await sendFeedback({ runId: 'run-1', score: 1, comment: 'Good' });
    expect(mockCreateFeedback).toHaveBeenCalled();
  });

  it('sendFeedback does nothing when tracing is disabled', async () => {
    mockTracingEnabled = false;
    resetLangSmithClient();
    await sendFeedback({ runId: 'run-1', score: 1 });
    expect(mockCreateFeedback).not.toHaveBeenCalled();
  });
});
