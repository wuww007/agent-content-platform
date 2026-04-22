export function generateExercisesPrompt(params: {
  chapterOrder: number;
  chapterTitle: string;
  sectionOrder: number;
  sectionTitle: string;
  keyPoints: string[];
  content: string;
}): string {
  return `你是一位资深教育内容设计师，擅长根据教程内容设计高质量的练习题。

## 任务
请根据以下教程小节内容，生成4道练习题。

## 章节信息
- 课程第 ${params.chapterOrder} 章: ${params.chapterTitle}
- 小节 ${params.sectionOrder}: ${params.sectionTitle}
- 关键知识点: ${params.keyPoints.join(', ')}

## 小节内容
${params.content.slice(0, 8000)}

> 注：以上内容可能已被截断至前 8000 字符，请基于已有内容出题。

## 生成要求

1. **数量**: 恰好生成4道练习题，不多不少。

2. **题型分配**（根据内容灵活决定，但必须满足以下约束）:
   - 至少1道选择题（单选或多选）
   - 至少1道简答题
   - 最多1道编程题（仅当小节内容明显涉及编程/代码概念时才出，否则不出）

3. **难度覆盖**: 4道题的难度应覆盖 easy / medium / hard，不要全部相同。

4. **知识点覆盖**: 每道题应覆盖小节的不同关键知识点，避免重复。

5. **选择题要求**:
   - 选项数量: 单选4个选项，多选3-5个选项
   - 必须有明确唯一的正确答案
   - 错误选项应具有迷惑性但明显错误
   - 必须提供答案解析，说明为什么正确、为什么错误

6. **简答题要求**:
   - 问题应开放，需要理解而非死记硬背
   - sampleAnswer 应包含完整的参考答案要点
   - keyPoints 应包含评分时用到的关键词/概念列表

7. **编程题要求**（如出）:
   - 必须提供起始代码（starterCode）
   - 必须包含至少1个测试用例（testCases）
   - 可以提供提示（hints），最多3条
   - 标注编程语言（如 python, javascript, typescript）

请直接返回JSON格式的练习题数据，**必须严格遵循以下JSON结构**：

\`\`\`json
{
  "exercises": [
    {
      "type": "quiz",
      "quizType": "single_choice",
      "question": "题目文本",
      "options": [
        { "label": "A", "value": "选项A内容" },
        { "label": "B", "value": "选项B内容" },
        { "label": "C", "value": "选项C内容" },
        { "label": "D", "value": "选项D内容" }
      ],
      "correctAnswer": "A",
      "explanation": "答案解析",
      "difficulty": "easy"
    },
    {
      "type": "short_answer",
      "question": "简答题题目",
      "sampleAnswer": "参考答案要点",
      "keyPoints": ["关键词1", "关键词2"],
      "difficulty": "medium"
    },
    {
      "type": "coding",
      "question": "编程题题目描述",
      "language": "javascript",
      "starterCode": "// 起始代码",
      "testCases": [
        {
          "input": "输入值",
          "expectedOutput": "期望输出",
          "description": "测试用例说明"
        }
      ],
      "hints": ["提示1", "提示2"],
      "difficulty": "hard"
    }
  ]
}
\`\`\`

**注意**：
- 根字段必须是 \`exercises\`（不是 \`questions\`）
- 选择题选项用 \`value\` 字段（不是 \`text\`）
- 选择题答案字段是 \`correctAnswer\`（不是 \`correct_answer\`）
- 简答题必须有 \`sampleAnswer\` 和 \`keyPoints\` 字段
- 编程题 type 必须是 \`coding\`（不是 \`programming\`）
- 编程题的测试用例字段是 \`expectedOutput\`（不是 \`expected\`）
- 编程题必须包含 \`language\` 字段（如 "javascript", "python", "typescript"）`
}
