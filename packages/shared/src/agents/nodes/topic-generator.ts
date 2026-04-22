import { createGLMTopicLLM } from '../../core/llm-tools.js';
import { generateTopicPrompt } from '../prompts/topic-generator.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { getPrismaContext, hasPrismaContext } from '../../core/prisma-context.js';
import { extractTextFromContent } from '../utils.js';

export async function topicGeneratorNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Starting topic generation node');

  if (!hasPrismaContext()) {
    throw new Error('Prisma client not set. Call setPrismaContext() before running the graph.');
  }

  try {
    // 如果已经有 topic（非空且不是占位符），跳过生成
    if (state.topic && state.topic.trim().length > 0 && !state.topic.startsWith('自动生成')) {
      logger.info({ topic: state.topic, generationId: state.generationId }, 'Topic already exists, skipping generation');
      return {};
    }

    // 获取 skillDescription
    const generation = await getPrismaContext().tutorialGeneration.findUnique({
      where: { id: state.generationId },
      select: { skillDescription: true, targetAudience: true },
    });

    if (!generation?.skillDescription) {
      logger.warn({ generationId: state.generationId }, 'No skillDescription found, cannot generate topic');
      throw new Error('技能描述不能为空');
    }

    // 调用 AI 生成主题
    const prompt = generateTopicPrompt(generation.skillDescription, generation.targetAudience);
    let generatedTopic = '';

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await createGLMTopicLLM().invoke(prompt);
        generatedTopic = extractTextFromContent(response.content).trim().replace(/^["']|["']$/g, '');
        break;
      } catch (e) {
        logger.warn({ err: e, generationId: state.generationId, attempt }, 'Topic generation failed, retrying');
        if (attempt === 3) {
          // 回退：直接从 skillDescription 提取关键词作为主题
          generatedTopic = generation.skillDescription;
        }
      }
    }

    // 验证生成的主题
    if (!generatedTopic || generatedTopic.length < 5) {
      throw new Error('生成的课程主题太短或为空');
    }

    logger.info({ topic: generatedTopic, generationId: state.generationId }, 'Generated topic from skill description');

    // 更新数据库中的 topic
    await getPrismaContext().tutorialGeneration.update({
      where: { id: state.generationId },
      data: { topic: generatedTopic },
    });

    return { topic: generatedTopic };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Topic generation failed');
    throw error;
  }
}
