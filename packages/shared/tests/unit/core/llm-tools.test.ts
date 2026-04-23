import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockBindTools = vi.fn();
const mockInvoke = vi.fn();

vi.mock('@langchain/openai', () => ({
  ChatOpenAI: vi.fn(function () {
    return {
      bindTools: mockBindTools,
    };
  }),
}));

import {
  createOutlineLLM,
  createChapterLLM,
  createSectionsOutlineLLM,
  createSectionContentLLM,
  createSectionContinuationLLM,
  createExerciseGeneratorLLM,
  createGLMOutlineReviewLLM,
  createGLMSectionsOutlineLLM,
  createGLMClarificationQuestionsLLM,
  createGLMSchemesLLM,
} from '../../../src/core/llm-tools.js';

describe('llm-tools factories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBindTools.mockReturnValue({ invoke: mockInvoke });
  });

  it('createOutlineLLM binds tool with forced choice', () => {
    const llm = createOutlineLLM();
    expect(mockBindTools).toHaveBeenCalledTimes(1);
    const [tools, options] = mockBindTools.mock.calls[0];
    expect(tools).toHaveLength(1);
    expect(tools[0].function.name).toBe('generate_outline');
    expect(options.tool_choice).toEqual({ type: 'function', function: { name: 'generate_outline' } });
    expect(typeof llm.invoke).toBe('function');
  });

  it('createSectionsOutlineLLM binds tool with forced choice', () => {
    const llm = createSectionsOutlineLLM();
    expect(mockBindTools).toHaveBeenCalledTimes(1);
    const [tools] = mockBindTools.mock.calls[0];
    expect(tools[0].function.name).toBe('generate_sections_outline');
    expect(tools[0].function.parameters.required).toContain('sections');
    expect(typeof llm.invoke).toBe('function');
  });

  it('createSectionContentLLM binds tool with forced choice', () => {
    const llm = createSectionContentLLM();
    expect(mockBindTools).toHaveBeenCalledTimes(1);
    const [tools] = mockBindTools.mock.calls[0];
    expect(tools[0].function.name).toBe('generate_section_content');
    expect(typeof llm.invoke).toBe('function');
  });

  it('createToolInvoker returns toolCall.args on success', async () => {
    const llm = createSectionContentLLM();
    mockInvoke.mockResolvedValue({
      tool_calls: [{ name: 'generate_section_content', args: { content: 'test' } }],
    });

    const result = await llm.invoke('prompt');
    expect(result).toEqual({ content: 'test' });
  });

  it('createToolInvoker throws when no tool_calls', async () => {
    const llm = createSectionContentLLM();
    mockInvoke.mockResolvedValue({ tool_calls: [] });

    await expect(llm.invoke('prompt')).rejects.toThrow('No tool call found in response');
  });

  it('createToolInvoker throws on wrong tool name', async () => {
    const llm = createSectionContentLLM();
    mockInvoke.mockResolvedValue({
      tool_calls: [{ name: 'wrong_tool', args: {} }],
    });

    await expect(llm.invoke('prompt')).rejects.toThrow('Unexpected tool call: wrong_tool');
  });

  it('createToolInvoker throws on null args', async () => {
    const llm = createSectionContentLLM();
    mockInvoke.mockResolvedValue({
      tool_calls: [{ name: 'generate_section_content', args: null }],
    });

    await expect(llm.invoke('prompt')).rejects.toThrow('Invalid tool call args');
  });

  it('all MiniMax factories use bindTools', () => {
    createChapterLLM();
    createSectionContinuationLLM();
    createExerciseGeneratorLLM();
    expect(mockBindTools).toHaveBeenCalledTimes(3);
  });

  it('all GLM factories use bindTools', () => {
    createGLMOutlineReviewLLM();
    createGLMSectionsOutlineLLM();
    createGLMClarificationQuestionsLLM();
    createGLMSchemesLLM();
    expect(mockBindTools).toHaveBeenCalledTimes(4);
  });
});
