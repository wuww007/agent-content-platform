import { createOutlineLLM } from '../../core/llm-tools.js';
import { createOutlinePrompt } from '../prompts/planner.js';
import { createOutlineRevisionPrompt } from '../prompts/planner-reviewer.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, GenerationStatus, ChapterAIGenerationStatus } from '@prisma/client';
import { outlineSchema, OutlineOutput, OutlineReviewResult } from '../schemas/index.js';

const llm = createOutlineLLM();

let prisma: PrismaClient | undefined;

export function setPlannerPrisma(client: PrismaClient) {
  prisma = client;
}

export async function plannerNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ topic: state.topic, generationId: state.generationId }, 'Starting planner node');

  if (!prisma) {
    throw new Error('Prisma client not set. Call setPlannerPrisma() before running the graph.');
  }

  try {
    // 先获取当前状态
    const existingGeneration = await prisma.tutorialGeneration.findUnique({
      where: { id: state.generationId },
      include: { course: { include: { chapters: true } } },
    });

    // 检查是否需要重新设计（审阅不通过）
    const reviewResult = state.reviewResult || (existingGeneration?.outlineReviewResult as unknown as OutlineReviewResult);
    const isRedesign = reviewResult && !reviewResult.isValid;

    if (existingGeneration?.course) {
      const chapterCount = existingGeneration.course.chapters.length;

      // 情况1：正常流程，已有章节且不需要重新设计
      if (chapterCount > 0 && !isRedesign) {
        logger.info(
          { courseId: existingGeneration.course.id, chapterCount, generationId: state.generationId },
          'Course and chapters already exist, skipping planner'
        );
        return {
          status: GenerationStatus.WRITING,
        };
      }

      // 情况2：需要重新设计
      if (isRedesign) {
        logger.info(
          { courseId: existingGeneration.course.id, chapterCount, generationId: state.generationId },
          'Redesigning outline based on review feedback'
        );

        // 删除旧章节和关联的 sections
        await prisma.section.deleteMany({
          where: {
            chapter: {
              courseId: existingGeneration.course.id
            }
          },
        });
        await prisma.chapter.deleteMany({
          where: { courseId: existingGeneration.course.id },
        });

        // 删除 course（需要重新创建新的）
        await prisma.course.delete({
          where: { id: existingGeneration.course.id },
        });

        // 注意：不清除 checkpoint，保留 research 结果
        // 只重置章节进度，writing 阶段会重新开始
        await prisma.tutorialGeneration.update({
          where: { id: state.generationId },
          data: {
            currentChapterIndex: 0,
            courseId: null, // 清除 courseId 关联
          },
        });

        // 强制刷新 existingGeneration 引用，标记为已删除
        existingGeneration.course = null as any;
      } else {
        // 情况3：没有章节，删除空的 course
        logger.warn(
          { courseId: existingGeneration.course.id, generationId: state.generationId },
          'Course exists but has no chapters, cleaning up and recreating'
        );
        await prisma.course.delete({
          where: { id: existingGeneration.course.id },
        });
      }
    }

    const searchResults = await prisma.searchResult.findMany({
      where: { generationId: state.generationId },
      select: { title: true, url: true, snippet: true },
    });

    // 根据是否需要重新设计，选择不同的 prompt
    let prompt: string;
    if (isRedesign && reviewResult && existingGeneration?.course) {
      // 使用已删除的旧章节信息进行重新设计
      const oldChapters = existingGeneration.course.chapters;

      prompt = createOutlineRevisionPrompt(
        state.topic,
        oldChapters.map((c) => ({
          order: c.order,
          title: c.title,
          description: c.description || '',
          keyPoints: (c.keyPoints as string[]) || [],
          estimatedReadTime: c.estimatedTime || 10,
        })),
        reviewResult,
        searchResults.map((r) => ({ title: r.title, snippet: r.snippet }))
      );
    } else {
      prompt = createOutlinePrompt(
        state.topic,
        searchResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }))
      );
    }

    // withStructuredOutput 直接返回解析后的数据
    const outline = await llm.invoke(prompt) as OutlineOutput;

    const parsed = outlineSchema.safeParse(outline);
    if (!parsed.success) {
      logger.error({ error: parsed.error, outline }, 'Outline validation failed');
      throw new Error(`Invalid outline format: ${parsed.error.message}`);
    }

    const validatedOutline = parsed.data;

    if (validatedOutline.chapters.length === 0) {
      throw new Error('Outline contains no chapters');
    }

    const slug = state.topic
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '');

    const courseSlug = `${slug}-${state.generationId.slice(0, 8)}`;

    // 先检查是否已存在有效的 course（非 redesign 情况）
    const existingCourseCheck = await prisma.course.findUnique({
      where: { slug: courseSlug },
      include: { chapters: true },
    });

    if (existingCourseCheck && existingCourseCheck.chapters.length > 0 && !isRedesign) {
      logger.info(
        { courseId: existingCourseCheck.id, slug: courseSlug, generationId: state.generationId, chapterCount: existingCourseCheck.chapters.length },
        'Course with chapters already exists, skipping'
      );
      return {
        status: GenerationStatus.WRITING,
      };
    }

    // 使用事务确保幂等性：删除-创建 在一个事务中完成
    const course = await prisma.$transaction(async (tx) => {
      // 再次检查是否已存在相同 slug 的 course（防止并发）
      const existingCourse = await tx.course.findUnique({
        where: { slug: courseSlug },
        include: { chapters: true },
      });

      if (existingCourse) {
        logger.info(
          { courseId: existingCourse.id, slug: courseSlug, generationId: state.generationId, chapterCount: existingCourse.chapters.length },
          'Deleting existing course before creating new one'
        );

        // 先删除关联的 sections 和 chapters（如果有）
        if (existingCourse.chapters.length > 0) {
          await tx.section.deleteMany({
            where: { chapter: { courseId: existingCourse.id } },
          });
          await tx.chapter.deleteMany({
            where: { courseId: existingCourse.id },
          });
        }

        await tx.course.delete({
          where: { id: existingCourse.id },
        });
      }

      // 创建新 course
      const newCourse = await tx.course.create({
        data: {
          slug: courseSlug,
          title: state.topic,
          description: `AI生成的课程: ${state.topic}`,
          isPublished: false,
          order: 0,
        },
      });

      // 创建 chapters
      for (const chapterOutline of validatedOutline.chapters) {
        const chapterSlug = `chapter-${chapterOutline.order}-${Date.now().toString(36)}`;

        await tx.chapter.create({
          data: {
            courseId: newCourse.id,
            slug: chapterSlug,
            title: chapterOutline.title,
            description: chapterOutline.description,
            content: '',
            difficulty: 'intermediate',
            estimatedTime: chapterOutline.estimatedReadTime,
            order: chapterOutline.order,
            isPublished: false,
            generationId: state.generationId,
            aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE,
            outlineDescription: chapterOutline.description,
            keyPoints: chapterOutline.keyPoints,
          },
        });
      }

      // 更新 TutorialGeneration
      await tx.tutorialGeneration.update({
        where: { id: state.generationId },
        data: { courseId: newCourse.id },
      });

      return newCourse;
    });

    logger.info(
      { chapterCount: validatedOutline.chapters.length, courseId: course.id, generationId: state.generationId, isRedesign },
      'Planning completed, chapters created in database'
    );

    return {
      status: GenerationStatus.WRITING,
      // 清除 reviewResult，这样 reviewer 会重新审阅新的大纲
      reviewResult: undefined,
    };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Planner node failed');
    throw error;
  }
}
