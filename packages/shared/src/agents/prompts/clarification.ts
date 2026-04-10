export function generateClarificationQuestionsPrompt(
  skillDescription: string,
  targetAudience: string
): string {
  return `基于以下技能描述和目标受众，生成 3-5 个澄清问题，帮助明确教程的具体方向。

技能描述：
${skillDescription}

目标受众：${targetAudience}

要求：
1. 问题应该涵盖：难度级别、应用场景、重点方向、时间投入、先决条件
2. 问题类型包括单选、多选和文本输入
3. 单选/多选问题必须提供选项
4. 问题要简洁明了，易于理解

输出格式：JSON数组
[
  {
    "id": "q1",
    "text": "问题文本",
    "type": "single_choice",
    "options": [
      { "value": "beginner", "label": "入门" },
      { "value": "intermediate", "label": "进阶" },
      { "value": "advanced", "label": "高级" }
    ]
  },
  {
    "id": "q2",
    "text": "另一个问题",
    "type": "text"
  }
]`;
}

export function generateSchemesPrompt(
  skillDescription: string,
  targetAudience: string,
  answers: Record<string, string>
): string {
  return `基于以下信息，生成 2-3 个不同的教程方案供用户选择。

技能描述：
${skillDescription}

目标受众：${targetAudience}

用户回答：
${JSON.stringify(answers, null, 2)}

要求：
1. 每个方案应有不同的侧重点或难度
2. 方案要具体、可执行
3. 包含用于搜索素材的关键词

输出格式：JSON数组
[
  {
    "id": "scheme-1",
    "title": "方案标题（简洁吸引人）",
    "description": "方案描述（100字以内）",
    "targetAudience": "具体目标受众",
    "learningObjectives": ["目标1", "目标2", "目标3"],
    "estimatedDuration": "预估时长（如：8小时）",
    "prerequisites": ["先决条件1", "先决条件2"],
    "searchKeywords": ["关键词1", "关键词2", "关键词3"]
  }
]`;
}
