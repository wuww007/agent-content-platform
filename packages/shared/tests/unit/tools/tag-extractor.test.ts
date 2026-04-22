import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  extractTagsFromQuery,
  extractTagsFromContent,
  fallbackTags,
} from '../../../src/agents/tools/tag-extractor.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';

const mockInvoke = vi.hoisted(() => vi.fn());

vi.mock('../../../src/core/llm-tools.js', () => ({
  createGLMTagsExtractionLLM: vi.fn().mockReturnValue({ invoke: mockInvoke }),
}));

vi.mock('../../../src/agents/utils.js', () => ({
  extractTextFromContent: vi.fn((content) => {
    if (typeof content === 'string') return content;
    return String(content);
  }),
}));

describe('extractTagsFromQuery', () => {
  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({ content: '[]' });
  });

  it('应正确解析 LLM 返回的 JSON 标签列表', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify(['react', 'hooks', 'frontend']),
    });

    const tags = await extractTagsFromQuery('React Hooks tutorial');
    expect(tags).toEqual(['react', 'hooks', 'frontend']);
  });

  it('应过滤无效标签并转换为 kebab-case', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify(['React JS', 'useEffect Hook', 'frontend', '', 123, 'a'.repeat(50)]),
    });

    const tags = await extractTagsFromQuery('React Hooks');
    expect(tags).toEqual(['react-js', 'useeffect-hook', 'frontend']);
  });

  it('标签数量不足时应合并 fallback', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify(['react']),
    });

    const tags = await extractTagsFromQuery('React Hooks tutorial for beginners');
    expect(tags.length).toBeGreaterThanOrEqual(3);
    expect(tags).toContain('react');
  });

  it('LLM 返回无效 JSON 时应使用 fallback', async () => {
    mockInvoke.mockResolvedValue({ content: 'not json at all' });

    const tags = await extractTagsFromQuery('React Hooks');
    expect(tags.length).toBeGreaterThanOrEqual(1);
  });

  it('LLM 抛出异常时应使用 fallback', async () => {
    mockInvoke.mockRejectedValue(new Error('Network error'));

    const tags = await extractTagsFromQuery('Docker Kubernetes');
    expect(tags.length).toBeGreaterThanOrEqual(1);
    expect(tags).toContain('docker');
    expect(tags).toContain('kubernetes');
  });

  it('非字符串 query 应被转换为字符串', async () => {
    mockInvoke.mockResolvedValue({ content: JSON.stringify(['react']) });

    await extractTagsFromQuery(null as any);
    expect(mockInvoke).toHaveBeenCalled();
    expect(typeof mockInvoke.mock.calls[0][0]).toBe('string');
  });
});

describe('extractTagsFromContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({ content: '[]' });
  });

  it('应正确解析 LLM 返回的内容标签', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify(['typescript', 'generics', 'type-system']),
    });

    const tags = await extractTagsFromContent('TypeScript Generics', 'Learn about type parameters');
    expect(tags).toEqual(['typescript', 'generics', 'type-system']);
  });

  it('LLM 返回无效 JSON 时应使用 fallback', async () => {
    mockInvoke.mockResolvedValue({ content: 'invalid' });

    await extractTagsFromContent('React', 'Official docs');
    expect(mockInvoke).toHaveBeenCalled();
  });

  it('非字符串 title/snippet 应被转换', async () => {
    mockInvoke.mockResolvedValue({ content: JSON.stringify(['react']) });

    await extractTagsFromContent(null as any, undefined as any);
    expect(mockInvoke).toHaveBeenCalled();
  });
});

describe('fallbackTags', () => {
  it('应识别已知技术词', () => {
    const tags = fallbackTags('How to use React with TypeScript');
    expect(tags).toContain('react');
    expect(tags).toContain('typescript');
  });

  it('无已知技术词时应提取有意义的词', () => {
    const tags = fallbackTags('foo-bar-baz qux example');
    expect(tags.length).toBeGreaterThanOrEqual(1);
    expect(tags).not.toContain('tutorial');
    expect(tags).not.toContain('guide');
  });

  it('全为停用词时应回退到截取前 3 个词', () => {
    const tags = fallbackTags('tutorial guide learn best practice');
    // 当过滤后不足 MIN_TAGS(3) 个，回退到全部词的前 3 个
    expect(tags.length).toBe(3);
  });

  it('应去重', () => {
    const tags = fallbackTags('react react REACT');
    expect(tags).toEqual(['react']);
  });

  it('空字符串应返回空数组', () => {
    const tags = fallbackTags('');
    expect(tags).toEqual([]);
  });
});
