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

请直接返回JSON格式的练习题数据。`;
}
