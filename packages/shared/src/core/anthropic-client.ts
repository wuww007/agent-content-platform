import { ChatOpenAI } from '@langchain/openai';

export interface AnthropicClientOptions {
  temperature?: number;
  model?: string;
  maxTokens?: number;
}

/**
 * Create a ChatOpenAI client configured for MiniMax remote API.
 *
 * NOTE: MiniMax-M2.7 does NOT work with LangChain's `withStructuredOutput()`
 * (both `jsonMode` and `strict: true` are incompatible). Use `bindTools()`
 * with manual `tool_calls` parsing for structured output instead.
 */
export function createAnthropicClient(options: AnthropicClientOptions = {}): ChatOpenAI {
  const { temperature = 0.2, model = 'MiniMax-M2.7', maxTokens = 4096 } = options;

  return new ChatOpenAI({
    model,
    apiKey: 'sk-cp-v-Dufm96hWl1rOVUXvDh7CVMZdpgE3pnMeJWNFLPQxWbiATEFOSNlsSibtgaFp55Xk9lCFV_AErNwL6bmO06GfNwwMnUuwZX6OlxpmvHiqRHxlhH5LsUwxI',
    temperature,
    topP: 0.9,
    maxTokens,
    modelKwargs: { reasoning_split: true },
    configuration: {
      baseURL: 'https://api.minimaxi.com/v1',
      defaultHeaders: {
        'User-Agent': 'claude-cli/1.0.77 (external, agent content pipeline)',
      },
    },
  });
}
