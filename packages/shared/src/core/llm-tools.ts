import {
  outlineSchema,
  chapterContentSchema,
  chapterSectionsOutlineSchema,
  sectionContentSchema,
  sectionExercisesSchema,
} from '../agents/schemas/index.js';
import {
  QuestionsResponseSchema,
  SchemesResponseSchema,
} from '../agents/schemas/clarification.js';
import { outlineReviewSchema } from '../agents/schemas/reviewer.js';
import { createAnthropicClient } from './anthropic-client.js';
import { createGLMClient } from './glm-client.js';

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

// ============================================================
// GLM-4-7B-Flash 工厂函数（轻量/中文任务，4+星推荐）
// ============================================================

/** 标签提取 LLM（temperature: 0，短输出） */
export function createGLMTagsExtractionLLM() {
  return createGLMClient({ temperature: 0, maxTokens: 256 });
}

/** 缓存相关性判断 LLM（temperature: 0，yes/no 判断） */
export function createGLMCacheRelevanceLLM() {
  return createGLMClient({ temperature: 0, maxTokens: 512 });
}

/** 搜索 Query 生成 LLM */
export function createGLMSearchQueryLLM() {
  return createGLMClient({ temperature: 0.2, maxTokens: 1024 });
}

/** 主题生成 LLM */
export function createGLMTopicLLM() {
  return createGLMClient({ temperature: 0.3, maxTokens: 512 });
}

/** 澄清问题生成 LLM */
export function createGLMClarificationQuestionsLLM() {
  const model = createGLMClient({ temperature: 0.3, maxTokens: 4096 });
  return model.withStructuredOutput(QuestionsResponseSchema, {
    name: "questions_response",
    strict: true,
  });
}

/** 教程方案生成 LLM */
export function createGLMSchemesLLM() {
  const model = createGLMClient({ temperature: 0.3, maxTokens: 8192 });
  return model.withStructuredOutput(SchemesResponseSchema, {
    name: "schemes_response",
    strict: true,
  });
}

/** 大纲 Review LLM */
export function createGLMOutlineReviewLLM() {
  const model = createGLMClient({ temperature: 0.2, maxTokens: 4096 });
  return model.withStructuredOutput(outlineReviewSchema, { method: "jsonMode" });
}

/** 章节大纲生成 LLM（中文内容） */
export function createGLMSectionsOutlineLLM() {
  const model = createGLMClient({ temperature: 0.4, maxTokens: 4096 });
  return model.withStructuredOutput(chapterSectionsOutlineSchema, { method: "jsonMode" });
}
