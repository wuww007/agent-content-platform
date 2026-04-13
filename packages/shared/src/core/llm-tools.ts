import { ChatAnthropic } from '@langchain/anthropic';
import {
  outlineSchema,
  chapterContentSchema,
  chapterSectionsOutlineSchema,
  sectionContentSchema,
} from '../agents/schemas/index.js';
import { config } from './config.js';

function createBaseLLM(temperature: number, maxTokens: number): ChatAnthropic {
  const clientOptions: Record<string, unknown> = {};

  if (config.anthropic.baseUrl) {
    clientOptions.baseURL = config.anthropic.baseUrl;
  }

  if (Object.keys(config.anthropic.headers).length > 0) {
    clientOptions.defaultHeaders = config.anthropic.headers;
  }

  const clientConfig: Record<string, unknown> = {
    model: config.anthropic.model,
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

export function createOutlineLLM() {
  const model = createBaseLLM(0.3, 4096);

  // 使用 withStructuredOutput 直接返回解析后的 Zod 对象
  return model.withStructuredOutput(outlineSchema);
}

export function createChapterLLM() {
  const model = createBaseLLM(0.4, 4096);

  return model.withStructuredOutput(chapterContentSchema);
}

export function createSectionsOutlineLLM() {
  const model = createBaseLLM(0.4, 4096);

  return model.withStructuredOutput(chapterSectionsOutlineSchema);
}

export function createSectionContentLLM() {
  const model = createBaseLLM(0.4, 8192);

  return model.withStructuredOutput(sectionContentSchema);
}

export function createSectionContinuationLLM() {
  const model = createBaseLLM(0.3, 8192);

  return model.withStructuredOutput(sectionContentSchema);
}
