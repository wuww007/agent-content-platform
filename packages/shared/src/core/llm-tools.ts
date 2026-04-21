import {
  outlineSchema,
  chapterContentSchema,
  chapterSectionsOutlineSchema,
  sectionContentSchema,
  sectionExercisesSchema,
} from '../agents/schemas/index.js';
import { createAnthropicClient } from './anthropic-client.js';

export function createOutlineLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 4096 });

  // 使用 withStructuredOutput 直接返回解析后的 Zod 对象
  // method: "jsonMode" 使用 LangChain 的 JSON 解析器，可处理模型返回的 markdown 包裹 JSON
  return model.withStructuredOutput(outlineSchema, { method: "jsonMode" });
}

export function createChapterLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 4096 });

  return model.withStructuredOutput(chapterContentSchema, { method: "jsonMode" });
}

export function createSectionsOutlineLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 4096 });

  return model.withStructuredOutput(chapterSectionsOutlineSchema, { method: "jsonMode" });
}

export function createSectionContentLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 8192 });

  return model.withStructuredOutput(sectionContentSchema, { method: "jsonMode" });
}

export function createSectionContinuationLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 8192 });

  return model.withStructuredOutput(sectionContentSchema, { method: "jsonMode" });
}

export function createExerciseGeneratorLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 8192 });

  return model.withStructuredOutput(sectionExercisesSchema, { method: "jsonMode" });
}
