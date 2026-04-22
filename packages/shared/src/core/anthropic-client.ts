import { ChatOpenAI } from '@langchain/openai';

export interface AnthropicClientOptions {
  temperature?: number;
  model?: string;
  maxTokens?: number;
}

/**
 * Create a ChatOpenAI client configured for MiniMax remote API.
 * Compatible with LangChain's withStructuredOutput() for schema-guided generation.
 */
export function createAnthropicClient(options: AnthropicClientOptions = {}): ChatOpenAI {
  const { temperature = 0.2, model = 'MiniMax-Text-01', maxTokens = 4096 } = options;

  return new ChatOpenAI({
    model,
    apiKey: 'YOUR_MINIMAX_API_KEY',
    temperature,
    topP: 0.9,
    maxTokens,
    modelKwargs: { reasoning_split: true },
    configuration: {
      baseURL: 'https://api.minimax.chat/v1',
      defaultHeaders: {
        'User-Agent': 'claude-cli/1.0.77 (external, agent content pipeline)',
      },
    },
  });
}
