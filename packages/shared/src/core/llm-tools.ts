import {
  outlineSchema,
  chapterContentSchema,
  chapterSectionsOutlineSchema,
  sectionContentSchema,
} from '../agents/schemas/index.js';
import { createAnthropicClient } from './anthropic-client.js';

export function createOutlineLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 4096 });

  // 使用 withStructuredOutput 直接返回解析后的 Zod 对象
  return model.withStructuredOutput(outlineSchema);
}

export function createChapterLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 4096 });

  return model.withStructuredOutput(chapterContentSchema);
}

export function createSectionsOutlineLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 4096 });

  return model.withStructuredOutput(chapterSectionsOutlineSchema);
}

export function createSectionContentLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 8192 });

  return model.withStructuredOutput(sectionContentSchema);
}

export function createSectionContinuationLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 8192 });

  return model.withStructuredOutput(sectionContentSchema);
}
