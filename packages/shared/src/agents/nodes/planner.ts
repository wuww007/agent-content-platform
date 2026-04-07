import { createAnthropicClient } from '../../core/anthropic-client.js';
import { createOutlinePrompt } from '../prompts/planner.js';
import { TutorialGenState, ChapterOutlineData } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, GenerationStatus, ChapterAIGenerationStatus } from '@prisma/client';

const model = createAnthropicClient({ temperature: 0.3, maxTokens: 4096 });

// 声明 prisma 变量类型
let prisma: PrismaClient | undefined;

export function setPlannerPrisma(client: PrismaClient) {
  prisma = client;
}

interface OutlineChapter {
  order: number;
  title: string;
  description: string;
  keyPoints: string[];
  estimatedReadTime: number;
}

export async function plannerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ topic: state.topic, generationId: state.generationId }, 'Starting planner node');

  if (!prisma) {
    throw new Error('Prisma client not set. Call setPlannerPrisma() before running the graph.');
  }

  try {
    // 幂等性检查：如果已经创建过 course 和 chapters，直接返回
    const existingGeneration = await prisma.tutorialGeneration.findUnique({
      where: { id: state.generationId },
      include: { course: { include: { chapters: true } } },
    });

    if (existingGeneration?.course) {
      const chapterCount = existingGeneration.course.chapters.length;
      if (chapterCount > 0) {
        logger.info(
          { courseId: existingGeneration.course.id, chapterCount, generationId: state.generationId },
          'Course and chapters already exist, skipping planner'
        );
        return {
          status: GenerationStatus.WRITING,
        };
      }

      // Course 存在但没有 chapters（事务部分失败），删除 course 重新创建
      logger.warn(
        { courseId: existingGeneration.course.id, generationId: state.generationId },
        'Course exists but has no chapters, cleaning up and recreating'
      );
      await prisma.course.delete({
        where: { id: existingGeneration.course.id },
      });
    }

    // 从数据库读取搜索结果
    const searchResults = await prisma.searchResult.findMany({
      where: { generationId: state.generationId },
      select: { title: true, url: true, snippet: true },
    });

    const prompt = createOutlinePrompt(
      state.topic,
      searchResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }))
    );
    const response = await model.invoke(prompt);
    const content = response.content as string;

    let outline: OutlineChapter[] = [];
    try {
      // Try to extract JSON from markdown code block first
      const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
      const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        outline = parsed.chapters || [];
      }
    } catch (e) {
      logger.error({ err: e, content }, 'Failed to parse outline');
      throw new Error('Failed to generate valid outline');
    }

    // 使用事务创建 Course 和 Chapters
    const slug = state.topic
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '');

    const course = await prisma.$transaction(async (tx) => {
      // 创建 Course
      const newCourse = await tx.course.create({
        data: {
          slug: `${slug}-${state.generationId.slice(0, 8)}`,
          title: state.topic,
          description: `AI生成的课程: ${state.topic}`,
          isPublished: false,
          order: 0,
        },
      });

      // 根据大纲创建 Chapter 记录（isPublished=false）
      for (const chapterOutline of outline) {
        const chapterSlug = `chapter-${chapterOutline.order}-${Date.now().toString(36)}`;

        await tx.chapter.create({
          data: {
            courseId: newCourse.id,
            slug: chapterSlug,
            title: chapterOutline.title,
            description: chapterOutline.description,
            content: '', // 初始为空，writer 节点填充
            difficulty: 'intermediate',
            estimatedTime: chapterOutline.estimatedReadTime,
            order: chapterOutline.order,
            isPublished: false,
            // AI 生成相关字段
            generationId: state.generationId,
            aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE,
            // 大纲字段
            outlineDescription: chapterOutline.description,
            keyPoints: chapterOutline.keyPoints,
          },
        });
      }

      // 关联 course 到 TutorialGeneration
      await tx.tutorialGeneration.update({
        where: { id: state.generationId },
        data: { courseId: newCourse.id },
      });

      return newCourse;
    });

    logger.info(
      { chapterCount: outline.length, courseId: course.id, generationId: state.generationId },
      'Planning completed, chapters created in database'
    );

    return {
      status: GenerationStatus.WRITING,
    };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Planner node failed');
    throw error;
  }
}
