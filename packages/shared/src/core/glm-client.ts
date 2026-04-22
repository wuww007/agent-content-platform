import { ChatOpenAI } from '@langchain/openai';
import { config } from './config.js';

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
    model: config.glm.model,
    apiKey: config.glm.apiKey,
    temperature,
    maxTokens,
    configuration: {
      baseURL: `${config.glm.baseUrl}/v1`,
    },
  });
}
