import { ChatOpenAI } from '@langchain/openai';
import { EventEmitter } from 'events';

EventEmitter.setMaxListeners(20);

export interface GLMClientOptions {
  temperature?: number;
  maxTokens?: number;
  thinkingDisabled?: boolean;
}

/**
 * Create a ChatOpenAI client configured for local vLLM server running GLM-4-7B-Flash.
 * Compatible with LangChain's withStructuredOutput() for schema-guided generation.
 */
export function createGLMClient(options: GLMClientOptions = {}): ChatOpenAI {
  const {
    temperature = 0.3,
    maxTokens = 4096,
    thinkingDisabled = true,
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
      chat_template_kwargs: {
        enable_thinking: !thinkingDisabled,
      },
    },
  });
}
