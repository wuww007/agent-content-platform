import { ChatAnthropic } from '@langchain/anthropic';
import { config } from './config.js';

export interface AnthropicClientOptions {
  temperature?: number;
  model?: string;
  maxTokens?: number;
}

export function createAnthropicClient(options: AnthropicClientOptions = {}): ChatAnthropic {
  const { temperature = 0.2, model = config.anthropic.model, maxTokens = 4096 } = options;

  const clientOptions: Record<string, unknown> = {};

  if (config.anthropic.baseUrl) {
    clientOptions.baseURL = config.anthropic.baseUrl;
  }

  if (Object.keys(config.anthropic.headers).length > 0) {
    clientOptions.defaultHeaders = config.anthropic.headers;
  }

  const clientConfig: Record<string, unknown> = {
    model,
    apiKey: config.anthropic.apiKey,
    temperature,
    topP: 0.9,
    maxTokens,
  };

  if (Object.keys(clientOptions).length > 0) {
    clientConfig.clientOptions = clientOptions;
  }

  return new ChatAnthropic(clientConfig);
}
