import { OutlineReviewResult } from '../schemas/reviewer.js';

interface ChapterInput {
  order: number;
  title: string;
  description: string;
  keyPoints: string[];
  estimatedReadTime: number;
}

interface PreviousAttempt {
  attemptNumber: number;
  issues: string[];
}

export function createOutlineReviewPrompt(
  topic: string,
  chapters: ChapterInput[],
  previousAttempts?: PreviousAttempt[]
): string {
  const chaptersText = chapters
    .map(
      (c) => `
章节 ${c.order}: ${c.title}
- 描述: ${c.description}
- 关键点: ${c.keyPoints.join(', ')}
- 预计阅读时间: ${c.estimatedReadTime}分钟
`
    )
    .join('\n');

  const previousAttemptsText = previousAttempts?.length
    ? `
之前的设计尝试（请避免重复这些问题）：
${previousAttempts
  .map(
    (a) => `
第 ${a.attemptNumber} 次尝试的问题：
${a.issues.map((i) => `  - ${i}`).join('\n')}
`
  )
  .join('\n')}
`
    : '';

  return `你是一位资深的课程设计审阅专家。请审阅以下关于 "${topic}" 的课程大纲，判断其设计质量。

${chaptersText}
${previousAttemptsText}

请从以下维度进行评估：

1. **逻辑连贯性 (logic_gap)**：章节之间是否有逻辑断层？后续章节是否依赖未在前序章节讲解的内容？

2. **顺序合理性 (order_issue)**：章节顺序是否符合学习规律？是否从基础到进阶？

3. **内容完整性 (content_missing)**：是否遗漏了该主题的核心知识点？是否覆盖了这个主题学习者必须掌握的内容？

4. **内容冗余 (content_redundancy)**：是否有重复讲解的内容？不同章节之间是否有大量重叠？

5. **难度递进 (difficulty_progression)**：难度是否循序渐进？初学者能否跟上？

6. **范围适当性 (scope_issue)**：整体范围是否过大或过小？是否能在合理时间内完成学习？

重要：如果这是重新设计的版本，请确保之前的问题已得到解决。

返回 JSON 格式：
{
  "isValid": true/false,
  "issues": [
    {
      "type": "logic_gap|order_issue|content_missing|content_redundancy|difficulty_progression|scope_issue",
      "severity": "error|warning",
      "description": "具体问题描述",
      "suggestion": "如何改进",
      "affectedChapters": [1, 2]
    }
  ],
  "overallFeedback": "总体评价和建议"
}

判断标准：
- isValid = true：大纲合理，可以开始编写内容（可以有一些warning，但不能有error级别的issue）
- isValid = false：存在error级别的issue，需要重新设计大纲`;
}

export function createOutlineRevisionPrompt(
  topic: string,
  currentChapters: ChapterInput[],
  reviewResult: OutlineReviewResult,
  searchResults: { title: string; snippet: string }[]
): string {
  const chaptersText = currentChapters
    .map(
      (c) => `
章节 ${c.order}: ${c.title}
- 描述: ${c.description}
- 关键点: ${c.keyPoints.join(', ')}
- 预计阅读时间: ${c.estimatedReadTime}分钟
`
    )
    .join('\n');

  const issuesText = reviewResult.issues
    .filter((i) => i.severity === 'error')
    .map(
      (i) => `
[${i.type}] ${i.description}
- 建议: ${i.suggestion}
- 受影响章节: ${i.affectedChapters?.join(', ') || '全部'}
`
    )
    .join('\n');

  const sourcesText = searchResults.map((r, i) => `${i + 1}. ${r.title}\n   ${r.snippet}`).join('\n\n');

  return `你是一位资深的课程设计师。之前的课程大纲审阅未通过，需要根据反馈重新设计。

主题: ${topic}

参考研究资料:
${sourcesText}

当前大纲（存在问题）:
${chaptersText}

需要解决的问题（error级别）:
${issuesText}

审阅者总体反馈:
${reviewResult.overallFeedback}

请基于以上反馈重新设计大纲。要求:
1. 解决所有指出的问题
2. 保持章节数量在 2-5 章之间
3. 每章预计阅读时间 10-15 分钟
4. 确保逻辑连贯、循序渐进

返回 JSON 格式:
{
  "chapters": [
    {
      "order": 1,
      "title": "章节标题",
      "description": "章节描述",
      "keyPoints": ["关键点1", "关键点2"],
      "estimatedReadTime": 12
    }
  ]
}`;
}
