import { describe, it, expect, vi, beforeEach } from 'vitest';
import { topicGeneratorNode } from '../../../src/agents/nodes/topic-generator.js';
import { prismaMock, resetPrismaMock } from '../../mocks/prisma.js';
import { setPrismaContext } from '../../../src/core/prisma-context.js';
import { GenerationStatus } from '@prisma/client';
import { TutorialGenState } from '../../../src/agents/state.js';

const mockInvoke = vi.hoisted(() => vi.fn());

vi.mock('../../../src/core/llm-tools.js', () => ({
  createGLMTopicLLM: vi.fn().mockReturnValue({ invoke: mockInvoke }),
}));

vi.mock('../../../src/agents/utils.js', () => ({
  extractTextFromContent: vi.fn((content) => {
    if (typeof content === 'string') return content;
    return String(content);
  }),
}));

describe('topicGeneratorNode', () => {
  const mockGenerationId = 'gen-123';

  const baseState: TutorialGenState = {
    generationId: mockGenerationId,
    topic: '',
    targetAudience: 'beginner',
    currentChapterIndex: 0,
    status: GenerationStatus.PLANNING,
    revisionAttempts: {},
  };

  beforeEach(() => {
    resetPrismaMock();
    setPrismaContext(prismaMock as any);
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({ content: 'React Hooks 完全指南' });
    prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
      skillDescription: 'React Hooks',
      targetAudience: 'beginner',
    } as any);
    prismaMock.tutorialGeneration.update.mockResolvedValue({ id: mockGenerationId } as any);
  });

  it('已有有效 topic 时应跳过生成', async () => {
    const state = { ...baseState, topic: 'Advanced React Patterns' };
    const result = await topicGeneratorNode(state);

    expect(mockInvoke).not.toHaveBeenCalled();
    expect(prismaMock.tutorialGeneration.update).not.toHaveBeenCalled();
    expect(result).toEqual({});
  });

  it('topic 以 "自动生成" 开头时应重新生成', async () => {
    const state = { ...baseState, topic: '自动生成占位符' };
    const result = await topicGeneratorNode(state);

    expect(mockInvoke).toHaveBeenCalled();
    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalled();
    expect(result.topic).toBe('React Hooks 完全指南');
  });

  it('无 skillDescription 时应抛出错误', async () => {
    prismaMock.tutorialGeneration.findUnique.mockResolvedValue({
      skillDescription: null,
      targetAudience: 'beginner',
    } as any);

    await expect(topicGeneratorNode(baseState)).rejects.toThrow('技能描述不能为空');
  });

  it('LLM 生成成功时应更新数据库并返回 topic', async () => {
    mockInvoke.mockResolvedValue({ content: 'TypeScript 高级类型系统' });

    const result = await topicGeneratorNode(baseState);

    expect(prismaMock.tutorialGeneration.update).toHaveBeenCalledWith({
      where: { id: mockGenerationId },
      data: { topic: 'TypeScript 高级类型系统' },
    });
    expect(result.topic).toBe('TypeScript 高级类型系统');
  });

  it('生成的主题过短时应抛出错误', async () => {
    mockInvoke.mockResolvedValue({ content: 'TS' });

    await expect(topicGeneratorNode(baseState)).rejects.toThrow('生成的课程主题太短或为空');
  });

  it('应移除生成主题的首尾引号', async () => {
    mockInvoke.mockResolvedValue({ content: '"Advanced React Patterns"' });

    const result = await topicGeneratorNode(baseState);
    expect(result.topic).toBe('Advanced React Patterns');
  });

  it('无 Prisma context 时应抛出错误', async () => {
    setPrismaContext(null as any);
    await expect(topicGeneratorNode(baseState)).rejects.toThrow('Prisma client not set');
  });

  it('LLM 失败 3 次后应使用 skillDescription 作为回退主题', async () => {
    mockInvoke.mockRejectedValue(new Error('GLM error'));

    const result = await topicGeneratorNode(baseState);

    expect(mockInvoke).toHaveBeenCalledTimes(3);
    expect(result.topic).toBe('React Hooks');
  });
});
