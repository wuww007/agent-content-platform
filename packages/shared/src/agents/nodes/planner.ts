import { createOutlineLLM } from '../../core/llm-tools.js';
import { createOutlinePrompt } from '../prompts/planner.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, GenerationStatus, ChapterAIGenerationStatus } from '@prisma/client';
import { outlineSchema, OutlineOutput } from '../schemas/index.js';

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

      logger.warn(
        { courseId: existingGeneration.course.id, generationId: state.generationId },
        'Course exists but has no chapters, cleaning up and recreating'
      );
      await prisma.course.delete({
        where: { id: existingGeneration.course.id },
      });
    }

    const searchResults = await prisma.searchResult.findMany({
      where: { generationId: state.generationId },
      select: { title: true, url: true, snippet: true },
    });

    const prompt = createOutlinePrompt(
      state.topic,
      searchResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }))
    );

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

    const course = await prisma.$transaction(async (tx) => {
      const newCourse = await tx.course.create({
        data: {
          slug: `${slug}-${state.generationId.slice(0, 8)}`,
          title: state.topic,
          description: `AI生成的课程: ${state.topic}`,
          isPublished: false,
          order: 0,
        },
      });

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

      await tx.tutorialGeneration.update({
        where: { id: state.generationId },
        data: { courseId: newCourse.id },
      });

      return newCourse;
    });

    logger.info(
      { chapterCount: validatedOutline.chapters.length, courseId: course.id, generationId: state.generationId },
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
