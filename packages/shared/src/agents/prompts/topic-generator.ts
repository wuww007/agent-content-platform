export function generateTopicPrompt(skillDescription: string, targetAudience: string): string {
  return `根据以下技能描述或岗位描述，生成一个简洁、有吸引力的课程主题（标题）。

技能描述/岗位描述：
${skillDescription}

目标受众：${targetAudience}

要求：
1. 课程主题应该准确反映技能描述的核心内容
2. 标题长度控制在 20-50 个字符之间
3. 语言风格适合目标受众
4. 避免使用过于技术化的缩写，除非是广为人知的术语
5. 标题应该具有吸引力，让人一眼就知道这门课程教什么

请直接返回课程主题，不要包含任何解释或额外内容。只返回一个字符串。`;
}
