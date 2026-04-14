/**
 * 从 LLM 响应内容中提取纯文本
 * 兼容本地模型返回的数组格式（string | { text?: string }）
 */
export function extractTextFromContent(content: unknown): string {
  if (Array.isArray(content)) {
    return content
      .map((c) => (typeof c === 'string' ? c : (c as { text?: string }).text ?? ''))
      .join('');
  }
  return String(content ?? '');
}
