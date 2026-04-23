import { ChatOpenAI } from "@langchain/openai";
import { createAnthropicClient } from './anthropic-client.js';
import { createGLMClient } from './glm-client.js';

/**
 * Create a tool-based LLM invoker that forces structured output via function calling.
 * Works around MiniMax-M2.7 and GLM-4-7B-Flash incompatibility with `withStructuredOutput()`.
 */
function createToolInvoker(
  model: ChatOpenAI,
  toolName: string,
  toolDescription: string,
  parameters: Record<string, unknown>,
) {
  const bound = model.bindTools(
    [
      {
        type: "function" as const,
        function: {
          name: toolName,
          description: toolDescription,
          parameters,
        },
      },
    ],
    {
      tool_choice: { type: "function" as const, function: { name: toolName } },
    }
  );

  return {
    async invoke(input: string): Promise<Record<string, unknown>> {
      const result = await bound.invoke(input);
      const toolCall = result.tool_calls?.[0];
      if (!toolCall) {
        throw new Error("No tool call found in response");
      }
      if (toolCall.name !== toolName) {
        throw new Error(`Unexpected tool call: ${toolCall.name}`);
      }
      if (!toolCall.args || typeof toolCall.args !== "object" || toolCall.args === null) {
        throw new Error(`Invalid tool call args: ${JSON.stringify(toolCall.args)}`);
      }
      return toolCall.args;
    },
  };
}

export function createOutlineLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 4096 });

  return createToolInvoker(
    model,
    "generate_outline",
    "Generate a tutorial outline with chapters",
    {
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
    }
  );
}

export function createChapterLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 4096 });

  return createToolInvoker(
    model,
    "generate_chapter_content",
    "Generate a tutorial chapter with content and code blocks",
    {
      type: "object",
      properties: {
        content: { type: "string", description: "章节正文内容（Markdown格式）" },
        codeBlocks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              language: { type: "string", description: "代码语言" },
              code: { type: "string", description: "代码内容" },
              description: { type: "string", description: "代码说明" },
            },
            required: ["language", "code", "description"],
          },
          description: "代码块列表",
        },
      },
      required: ["content", "codeBlocks"],
    }
  );
}

export function createSectionsOutlineLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 4096 });

  return createToolInvoker(
    model,
    "generate_sections_outline",
    "Generate a sections outline for a tutorial chapter",
    {
      type: "object",
      properties: {
        sections: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "小节唯一标识" },
              title: { type: "string", description: "小节标题" },
              keyPoints: {
                type: "array",
                items: { type: "string" },
                description: "小节要点列表",
              },
              targetLength: {
                type: "integer",
                description: "目标字数",
              },
            },
            required: ["id", "title", "keyPoints", "targetLength"],
          },
          description: "章节小节列表（细粒度拆分，3-10小节）",
        },
      },
      required: ["sections"],
    }
  );
}

export function createSectionContentLLM() {
  const model = createAnthropicClient({ temperature: 0.4, maxTokens: 8192 });

  return createToolInvoker(
    model,
    "generate_section_content",
    "Generate content for a tutorial section",
    {
      type: "object",
      properties: {
        content: {
          type: "string",
          description: "小节正文内容",
        },
      },
      required: ["content"],
    }
  );
}

export function createSectionContinuationLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 8192 });

  return createToolInvoker(
    model,
    "continue_section_content",
    "Continue writing content for a tutorial section",
    {
      type: "object",
      properties: {
        content: {
          type: "string",
          description: "续写部分的内容（Markdown格式，不包含小节标题）",
        },
      },
      required: ["content"],
    }
  );
}

export function createExerciseGeneratorLLM() {
  const model = createAnthropicClient({ temperature: 0.3, maxTokens: 8192 });

  return createToolInvoker(
    model,
    "generate_section_exercises",
    "Generate exercises for a tutorial section",
    {
      type: "object",
      properties: {
        exercises: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: ["quiz", "short_answer", "coding"],
                description: "题目类型",
              },
              question: { type: "string", description: "题目" },
              difficulty: {
                type: "string",
                enum: ["easy", "medium", "hard"],
                description: "难度",
              },
              quizType: {
                type: "string",
                enum: ["single_choice", "multiple_choice"],
                description: "单选或多选",
              },
              options: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string", description: "选项文本" },
                    value: { type: "string", description: "选项标识" },
                  },
                  required: ["label", "value"],
                },
                description: "选项列表",
              },
              correctAnswer: { type: "string", description: "正确答案" },
              explanation: { type: "string", description: "答案解析" },
              sampleAnswer: { type: "string", description: "参考答案要点" },
              keyPoints: {
                type: "array",
                items: { type: "string" },
                description: "评分关键词列表",
              },
              starterCode: { type: "string", description: "起始代码" },
              solution: { type: "string", description: "参考答案" },
              hints: {
                type: "array",
                items: { type: "string" },
                description: "提示（最多3条）",
              },
              testCases: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    input: { type: "string", description: "输入" },
                    expectedOutput: { type: "string", description: "期望输出" },
                    description: { type: "string", description: "测试用例说明" },
                    isHidden: { type: "boolean", description: "是否为隐藏测试用例" },
                  },
                  required: ["input", "expectedOutput"],
                },
                description: "测试用例",
              },
              language: { type: "string", description: "编程语言" },
            },
            required: ["type", "question", "difficulty"],
          },
          description: "恰好4道练习题",
        },
      },
      required: ["exercises"],
    }
  );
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
  return createToolInvoker(
    model,
    "questions_response",
    "Generate clarification questions for a tutorial topic",
    {
      type: "object",
      properties: {
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "问题唯一标识" },
              text: { type: "string", description: "问题文本" },
              type: {
                type: "string",
                enum: ["single_choice", "multiple_choice", "text"],
                description: "问题类型",
              },
              options: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    value: { type: "string", description: "选项值" },
                    label: { type: "string", description: "选项标签" },
                  },
                  required: ["value", "label"],
                },
                description: "选项列表",
              },
            },
            required: ["id", "text", "type", "options"],
          },
          description: "澄清问题列表",
        },
      },
      required: ["questions"],
    }
  );
}

/** 教程方案生成 LLM */
export function createGLMSchemesLLM() {
  const model = createGLMClient({ temperature: 0.3, maxTokens: 8192 });
  return createToolInvoker(
    model,
    "schemes_response",
    "Generate tutorial scheme proposals",
    {
      type: "object",
      properties: {
        schemes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "方案唯一标识" },
              title: { type: "string", description: "方案标题" },
              description: { type: "string", description: "方案描述" },
              targetAudience: { type: "string", description: "目标受众" },
              learningObjectives: {
                type: "array",
                items: { type: "string" },
                description: "学习目标列表",
              },
              estimatedDuration: { type: "string", description: "预计时长" },
              prerequisites: {
                type: "array",
                items: { type: "string" },
                description: "前置知识列表",
              },
              searchKeywords: {
                type: "array",
                items: { type: "string" },
                description: "搜索关键词列表",
              },
            },
            required: ["id", "title", "description", "targetAudience", "learningObjectives", "estimatedDuration", "prerequisites", "searchKeywords"],
          },
          description: "教程方案列表",
        },
      },
      required: ["schemes"],
    }
  );
}

/** 大纲 Review LLM */
export function createGLMOutlineReviewLLM() {
  const model = createGLMClient({ temperature: 0.2, maxTokens: 4096 });
  return createToolInvoker(
    model,
    "review_outline",
    "Review a tutorial outline and provide feedback",
    {
      type: "object",
      properties: {
        isValid: { type: "boolean", description: "大纲是否通过验证" },
        issues: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: ["logic_gap", "order_issue", "content_missing", "content_redundancy", "difficulty_progression", "scope_issue"],
                description: "问题类型",
              },
              severity: {
                type: "string",
                enum: ["error", "warning"],
                description: "严重程度",
              },
              description: { type: "string", description: "问题描述" },
              suggestion: { type: "string", description: "改进建议" },
              affectedChapters: {
                type: "array",
                items: { type: "integer" },
                description: "受影响的章节序号",
              },
            },
            required: ["type", "severity", "description", "suggestion"],
          },
          description: "发现的问题列表",
        },
        overallFeedback: { type: "string", description: "总体评价和改进建议" },
      },
      required: ["isValid", "issues", "overallFeedback"],
    }
  );
}

/** 章节大纲生成 LLM（中文内容） */
export function createGLMSectionsOutlineLLM() {
  const model = createGLMClient({ temperature: 0.4, maxTokens: 4096 });
  return createToolInvoker(
    model,
    "generate_sections_outline",
    "Generate a sections outline for a tutorial chapter",
    {
      type: "object",
      properties: {
        sections: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "小节唯一标识" },
              title: { type: "string", description: "小节标题" },
              keyPoints: {
                type: "array",
                items: { type: "string" },
                description: "小节要点列表",
              },
              targetLength: {
                type: "integer",
                description: "目标字数",
              },
            },
            required: ["id", "title", "keyPoints", "targetLength"],
          },
          description: "章节小节列表（细粒度拆分，3-10小节）",
        },
      },
      required: ["sections"],
    }
  );
}
