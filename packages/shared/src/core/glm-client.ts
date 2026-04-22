import { ChatOpenAI } from '@langchain/openai';

export interface GLMClientOptions {
  temperature?: number;
  maxTokens?: number;
}

/**
 * Create a ChatOpenAI client configured for local vLLM server running GLM-4-7B-Flash.
 * Compatible with LangChain's withStructuredOutput() for schema-guided generation.
 */
export function createGLMClient(options: GLMClientOptions = {}): ChatOpenAI {
  const {
    temperature = 0.3,
    maxTokens = 4096,
  } = options;

  return new ChatOpenAI({
    model: '/home/wuww5511/models/cyankiwi/GLM-4___7-Flash-AWQ-4bit',
    apiKey: 'dummy',
    temperature,
    maxTokens,
    configuration: {
      baseURL: 'http://wuww:8000/v1',
    },
    modelKwargs: {
      thinking_disabled: true,
    },
  });
}
