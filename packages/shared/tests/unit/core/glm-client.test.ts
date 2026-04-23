import { describe, it, expect, vi } from 'vitest';

const capturedArgs: unknown[] = [];
const mockInstances: Array<{ invoke: ReturnType<typeof vi.fn> }> = [];

vi.mock('@langchain/openai', () => ({
  ChatOpenAI: vi.fn(function (this: unknown, args: unknown) {
    capturedArgs.push(args);
    const config = args as Record<string, unknown>;
    const instance = {
      invoke: vi.fn(async () => {
        const modelKwargs = (config.modelKwargs ?? {}) as Record<string, unknown>;
        const chatTemplateKwargs = (modelKwargs.chat_template_kwargs ?? {}) as Record<string, unknown>;
        const disabled = chatTemplateKwargs.enable_thinking === false;
        return {
          content: '最终答案',
          additional_kwargs: disabled
            ? {}
            : { reasoning_content: '推理过程' },
        };
      }),
    };
    mockInstances.push(instance);
    return instance;
  }),
}));

import { createGLMClient } from '../../../src/core/glm-client.js';

describe('GLM client', () => {
  it('creates client with correct default configuration', () => {
    createGLMClient();

    const callArg = capturedArgs[capturedArgs.length - 1] as Record<string, unknown>;

    expect(callArg.model).toBe('/home/wuww5511/models/cyankiwi/GLM-4___7-Flash-AWQ-4bit');
    expect(callArg.apiKey).toBe('dummy');
    expect(callArg.temperature).toBe(0.3);
    expect(callArg.maxTokens).toBe(4096);
    expect((callArg.configuration as Record<string, unknown>).baseURL).toBe('http://wuww:8000/v1');
  });

  it('defaults to thinking disabled via modelKwargs', () => {
    createGLMClient();

    const callArg = capturedArgs[capturedArgs.length - 1] as Record<string, unknown>;
    expect(callArg.modelKwargs).toEqual({ chat_template_kwargs: { enable_thinking: false } });
  });

  it('allows overriding temperature and maxTokens', () => {
    createGLMClient({ temperature: 0.5, maxTokens: 2048 });

    const callArg = capturedArgs[capturedArgs.length - 1] as Record<string, unknown>;
    expect(callArg.temperature).toBe(0.5);
    expect(callArg.maxTokens).toBe(2048);
  });

  it('when thinking_disabled is false, invoke returns both content and reasoning', async () => {
    const client = createGLMClient({ thinkingDisabled: false });
    const result = await client.invoke([{ role: 'user', content: 'test' }]);

    expect(result.content).toBe('最终答案');
    expect(result.additional_kwargs.reasoning_content).toBe('推理过程');
  });

  it('when thinking_disabled is true, invoke returns content with empty reasoning', async () => {
    const client = createGLMClient({ thinkingDisabled: true });
    const result = await client.invoke([{ role: 'user', content: 'test' }]);

    expect(result.content).toBe('最终答案');
    expect(result.additional_kwargs.reasoning_content).toBeUndefined();
  });
});
