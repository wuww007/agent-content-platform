import {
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

  const bound = model.bindTools([{
    type: "function" as const,
    function: {
      name: "generate_outline",
      description: "Generate a tutorial outline with chapters",
      parameters: {
        type: "object",
        properties: {
          chapters: {
            type: "array",
            items: {
              type: "object",
              properties: {
                order: { type: "number", description: "章节顺序编号，从1开始" },
                title: { type: "string", description: "章节标题" },
                description: { type: "string", description: "章节描述" },
                keyPoints: { type: "array", items: { type: "string" }, description: "关键知识点列表" },
                estimatedReadTime: { type: "number", description: "预计阅读时间（分钟）" },
              },
              required: ["order", "title", "description", "keyPoints", "estimatedReadTime"],
            },
            description: "课程大纲章节列表（根据topic复杂度，8-20章，优先细粒度拆分）",
          },
        },
        required: ["chapters"],
      },
    },
  }], {
    tool_choice: { type: "function" as const, function: { name: "generate_outline" } },
  });

  return {
    async invoke(input: string) {
      const result = await bound.invoke(input);
      const toolCall = result.tool_calls?.[0];
      if (!toolCall) {
        throw new Error("No tool call found in response");
      }
      if (toolCall.name !== "generate_outline") {
        throw new Error(`Unexpected tool call: ${toolCall.name}`);
      }
      if (!toolCall.args || typeof toolCall.args !== "object") {
        throw new Error(`Invalid tool call args: ${JSON.stringify(toolCall.args)}`);
      }
      return toolCall.args;
    },
  };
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
