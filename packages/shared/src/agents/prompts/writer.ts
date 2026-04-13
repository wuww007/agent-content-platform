import { SourceType } from '@prisma/client';

interface OutlineInput {
  order: number;
  title: string;
  description: string;
  keyPoints: string[];
}

interface SearchResultInput {
  title: string;
  url: string;
  snippet: string;
  isOfficial?: boolean;
  sourceType?: SourceType;
  domainScore?: number;
  relevanceScore?: number;
  fromContext7?: boolean;
}

interface SectionInput {
  id: string;
  title: string;
  keyPoints: string[];
  targetLength: number;
}

interface ContextSectionInput {
  title: string;
  keyPoints: string[];
  content?: string;
}

export function writeChapterPrompt(outline: OutlineInput, searchResults: SearchResultInput[]): string {
  const sourcesText = searchResults.slice(0, 2).map(r => `- ${r.title}: ${r.url}`).join('\n');
  return `SUMMARY ONLY (MAX 50 words): ${outline.title}

Points: ${outline.keyPoints.slice(0, 2).join(', ')}

RULES:
- 2 bullet points max
- 2 lines code max
- MUST fit in 500 tokens

JSON:
{"title":"${outline.title}","content":"## ${outline.title}\\n\\n- P1\\n- P2\\n\`\`\`\\ncode\\n\`\`\`","codeBlocks":[]}`;
}

/**
 * 生成章节小节大纲的 Prompt
 * 将章节拆分为多个逻辑 sections，每个 section 有明确的目标和要点
 */
export function generateSectionsPrompt(
  chapter: OutlineInput,
  searchResults: SearchResultInput[]
): string {
  // 添加可信度标记
  const sourcesText = searchResults
    .map((r, i) => {
      const badge = r.isOfficial ? '🏆 [官方]' :
                    r.sourceType === 'EDUCATIONAL' ? '📚 [权威]' : '';
      return `${i + 1}. ${badge} ${r.title}\n   ${r.snippet.slice(0, 200)}`;
    })
    .join('\n');

  return `你是一个专业的技术教程作者。请将以下章节拆分为多个小节，每个小节聚焦一个具体的知识点或技能点。

## 章节信息

**标题**: ${chapter.title}
**序号**: ${chapter.order}
**描述**: ${chapter.description}
**关键知识点**: ${chapter.keyPoints.join(', ')}

## 参考资料

${sourcesText || '无'}

## 任务要求

1. 将章节拆分为 2-6 个小节
2. 每个小节应该有：
   - 唯一的 id（使用小写字母和下划线）
   - 清晰的标题
   - 2-5 个关键要点
   - 合理的目标字数（300-1000字）
3. 小节之间要有逻辑递进关系
4. 覆盖所有关键知识点
5. 第一个小节应该是引入/概述，最后一个小节应该是总结/实践

## 参考资料使用指引

- 🏆 [官方] 来源是最权威的，确保内容准确
- 📚 [权威] 来源是高质量的教育内容
- 参考资料按可信度排序，优先参考排在前面的

## 输出格式

返回一个 JSON 对象，包含 sections 数组：

{\n  "sections": [\n    {\n      "id": "intro",\n      "title": "小节标题",\n      "keyPoints": ["要点1", "要点2", "要点3"],\n      "targetLength": 500\n    }\n  ]\n}`;
}

/**
 * 展开单个 section 内容的 Prompt
 * 根据 section 的定义和上下文，生成完整的内容
 */
export function expandSectionPrompt(
  section: SectionInput,
  contextSections: ContextSectionInput[],
  searchResults: SearchResultInput[]
): string {
  const contextText =
    contextSections.length > 0
      ? contextSections
          .map(
            (s) =>
              `- ${s.title}: ${s.keyPoints.join(', ')}${
                s.content ? `\n  已生成内容摘要: ${s.content.slice(0, 200)}...` : ''
              }`
          )
          .join('\n')
      : '无前置小节';

  // 按可信度和相关性排序并添加标记
  const sortedResults = [...searchResults].sort((a, b) => {
    // 最优先 Context7 来源
    if (a.fromContext7 && !b.fromContext7) return -1;
    if (!a.fromContext7 && b.fromContext7) return 1;
    // 其次优先官方来源
    if (a.isOfficial && !b.isOfficial) return -1;
    if (!a.isOfficial && b.isOfficial) return 1;
    // 然后按相关性
    return (b.relevanceScore || 0) - (a.relevanceScore || 0);
  });

  const sourcesText = sortedResults
    .map((r) => {
      const badge = r.fromContext7 ? '🔍 Context7' :
                    r.isOfficial ? '🏆 官方' :
                    r.sourceType === 'EDUCATIONAL' ? '📚 权威' :
                    r.relevanceScore && r.relevanceScore > 0.5 ? '✓ 高度相关' : '';
      return `- ${badge} ${r.title}\n  ${r.snippet.slice(0, 150)}\n  参考: ${r.url}`;
    })
    .join('\n\n');

  return `你是一个专业的技术教程作者。请为以下小节生成详细、专业、易懂的内容。

## 当前小节信息

**ID**: ${section.id}
**标题**: ${section.title}
**关键要点**: ${section.keyPoints.join(', ')}
**目标字数**: ${section.targetLength} 字

## 前置小节上下文

${contextText}

## 参考资料（已按权威性和相关性排序）

${sourcesText || '无'}

## 写作指引

1. **内容深度**: 深入讲解每个关键要点，提供具体的例子和解释
2. **代码示例**: 如适用，包含清晰、可运行的代码示例，使用 \`\`\`language 格式
3. **连贯性**: 与前置小节保持逻辑连贯，自然过渡
4. **参考资料使用**:
   - **🔍 Context7 来源是通过 MCP 工具从官方文档查询到的参考，最优先使用**
   - **🏆 [官方]** 来源是最权威的，确保内容准确
   - **✓ 高度相关** 的资料提供了当前小节的具体实现细节
   - 如果参考资料与你要表达的内容冲突，**以 Context7 / 官方文档为准**
   - 涉及代码示例时，**务必验证语法正确性**
5. **格式规范**: 使用 Markdown 格式，包括：
   - 适当的标题层级
   - 列表和编号
   - 代码块（带语言标识）
   - 重点内容加粗
6. **字数控制**: 内容长度应在目标字数的 ±20% 范围内
7. **专业准确**: 技术概念准确，术语使用规范

## 输出格式

返回一个 JSON 对象：

{\n  "content": "小节正文内容（Markdown格式，不包含小节标题）",\n  "codeBlocks": [\n    {\n      "language": "typescript",\n      "code": "const example = 'code';",\n      "description": "代码说明"\n    }\n  ]\n}

注意：content 中不需要包含小节标题（如 "## ${section.title}"），标题会在合并时自动添加。`;
}

/**
 * 续写被截断 section 内容的 Prompt
 * 当模型输出被截断时，传入已有内容，要求继续写完
 */
export function continueSectionPrompt(
  section: SectionInput,
  existingContent: string,
  existingCodeBlocks: { language: string; code: string; description: string }[] | undefined,
  reason: string,
  contextSections: ContextSectionInput[] = [],
  searchResults: SearchResultInput[] = []
): string {
  const codeBlocksText = existingCodeBlocks && existingCodeBlocks.length > 0
    ? existingCodeBlocks.map((cb, i) => `${i + 1}. [${cb.language}] ${cb.description}`).join('\n')
    : '无';

  const contextText = contextSections.length > 0
    ? contextSections.map((s) => `- ${s.title}: ${s.keyPoints.join(', ')}${s.content ? `\n  已生成内容摘要: ${s.content.slice(0, 200)}...` : ''}`).join('\n')
    : '无前置小节';

  const sortedResults = [...searchResults].sort((a, b) => {
    // 最优先 Context7 来源
    if (a.fromContext7 && !b.fromContext7) return -1;
    if (!a.fromContext7 && b.fromContext7) return 1;
    // 其次优先官方来源
    if (a.isOfficial && !b.isOfficial) return -1;
    if (!a.isOfficial && b.isOfficial) return 1;
    return (b.relevanceScore || 0) - (a.relevanceScore || 0);
  });

  const sourcesText = sortedResults
    .map((r) => {
      const badge = r.fromContext7 ? '🔍 Context7' :
                    r.isOfficial ? '🏆 官方' :
                    r.sourceType === 'EDUCATIONAL' ? '📚 权威' :
                    r.relevanceScore && r.relevanceScore > 0.5 ? '✓ 高度相关' : '';
      return `- ${badge} ${r.title}\n  ${r.snippet.slice(0, 150)}\n  参考: ${r.url}`;
    })
    .join('\n\n');

  return `你是一个专业的技术教程作者。之前生成的小节内容因 ${reason} 而中断，请你继续写完剩余内容，确保小节完整、连贯。

## 当前小节信息

**ID**: ${section.id}
**标题**: ${section.title}
**关键要点**: ${section.keyPoints.join(', ')}
**目标字数**: ${section.targetLength} 字

## 前置小节上下文

${contextText}

## 参考资料（已按相关性和可信度排序）

${sourcesText || '无'}

## 已生成的内容（需要接着下文继续）

${existingContent}

## 已生成的代码块

${codeBlocksText}

## 续写要求

1. **紧接上文**：从已有内容的末尾继续，不要重复已有段落
2. **内容完整**：确保所有关键要点都已覆盖，结尾自然收束
3. **代码块处理**：如果中断发生在代码块中间，请在返回的 JSON 中补全该 codeBlock；如果代码块已完整，可新增或保持已有
4. **格式一致**：继续使用 Markdown 格式，代码块使用 \`\`\`language 格式
5. **参考资料使用**：🔍 Context7 来源最优先使用，其次是 🏆 官方文档，确保技术准确性
6. **字数控制**：续写后总长度应接近目标字数（±20%）
7. **输出格式**：返回一个 JSON 对象，包含**续写部分**的 content 和完整的 codeBlocks 数组

## 输出格式

{\n  "content": "续写部分的内容（Markdown格式，不包含小节标题）",\n  "codeBlocks": [\n    {\n      "language": "typescript",\n      "code": "const example = 'code';",\n      "description": "代码说明"\n    }\n  ]\n}

注意：
- content 字段只需要包含**新增/续写**的文本内容，不需要重复上文
- codeBlocks 字段应包含**本节所有代码块**（已有的 + 新增的/补全的），系统会用这个完整列表替换旧列表
- 不要包含小节标题`;
}
