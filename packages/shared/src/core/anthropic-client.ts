import { ChatOpenAI } from '@langchain/openai';
import type { BaseMessage } from '@langchain/core/messages';
import { config } from './config.js';

export interface AnthropicClientOptions {
  temperature?: number;
  model?: string;
  maxTokens?: number;
}

const THINK_TAG_RE = /<think>[\s\S]*?<\/think>\s*/g;

function stripThinkTags(content: unknown): unknown {
  if (typeof content === 'string') {
    return content.replace(THINK_TAG_RE, '').trim();
  }
  if (Array.isArray(content)) {
    return content.map((item) =>
      typeof item === 'object' && item !== null && 'text' in item
        ? { ...item, text: stripThinkTags(item.text) }
        : item,
    );
  }
  return content;
}

export function createAnthropicClient(options: AnthropicClientOptions = {}): ChatOpenAI {
  const { temperature = 0.2, model = config.anthropic.model, maxTokens = 4096 } = options;

  const configuration: Record<string, unknown> = {};

  if (config.anthropic.baseUrl) {
    configuration.baseURL = config.anthropic.baseUrl;
  }

  if (Object.keys(config.anthropic.headers).length > 0) {
    configuration.defaultHeaders = config.anthropic.headers;
  }

  const clientConfig: Record<string, unknown> = {
    model,
    apiKey: config.anthropic.apiKey,
    temperature,
    topP: 0.9,
    maxTokens,
  };

  if (Object.keys(configuration).length > 0) {
    clientConfig.configuration = configuration;
  }

  const client = new ChatOpenAI(clientConfig);

  // 包装 invoke 以过滤推理模型的 <think> 标签
  const originalInvoke = client.invoke.bind(client);
  client.invoke = async function (input, options): Promise<BaseMessage> {
    const result = await originalInvoke(input, options);
    if (result && typeof result.content !== 'undefined') {
      const stripped = stripThinkTags(result.content);
      return { ...result, content: stripped } as BaseMessage;
    }
    return result;
  } as typeof client.invoke;

  return client;
}
