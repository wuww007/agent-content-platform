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

/**
 * 修复 LLM 生成的 JSON 中常见的格式错误。
 * 主要处理字符串值内未转义的实际换行符（\n、\r），
 * 这类错误会导致 JSON.parse 失败。
 */
export function sanitizeLlmJson(jsonText: string): string {
  let result = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < jsonText.length; i++) {
    const ch = jsonText[i];

    if (inString) {
      if (escaped) {
        result += ch;
        escaped = false;
      } else if (ch === '\\') {
        result += ch;
        escaped = true;
      } else if (ch === '"') {
        result += ch;
        inString = false;
      } else if (ch === '\n') {
        result += '\\n';
      } else if (ch === '\r') {
        result += '\\r';
      } else {
        result += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      result += ch;
    }
  }

  return result;
}
