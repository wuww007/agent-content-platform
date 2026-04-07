import { createOutlineLLM } from "../../core/llm-tools.js";
import { createOutlinePrompt } from "../prompts/planner.js";
import { createOutlineRevisionPrompt } from "../prompts/planner-reviewer.js";
import { TutorialGenState } from "../state.js";
import { logger } from "../../core/logger.js";
import {
  PrismaClient,
  GenerationStatus,
  ChapterAIGenerationStatus,
} from "@prisma/client";
import {
  outlineSchema,
  OutlineOutput,
  OutlineReviewResult,
  OutlineChapter,
} from "../schemas/index.js";

const llm = createOutlineLLM();

let prisma: PrismaClient | undefined;

export function setPlannerPrisma(client: PrismaClient) {
  prisma = client;
}

export async function plannerNode(
  state: TutorialGenState,
): Promise<Partial<TutorialGenState>> {
  logger.info(
    { topic: state.topic, generationId: state.generationId },
    "Starting planner node",
  );

  if (!prisma) {
    throw new Error(
      "Prisma client not set. Call setPlannerPrisma() before running the graph.",
    );
  }

  try {
    // 先获取当前状态
    const existingGeneration = await prisma.tutorialGeneration.findUnique({
      where: { id: state.generationId },
      include: { course: { include: { chapters: true } } },
    });

    // 检查是否需要重新设计（审阅不通过）
    const reviewResult =
      state.reviewResult ||
      (existingGeneration?.outlineReviewResult as unknown as OutlineReviewResult);
    const isRedesign = reviewResult && !reviewResult.isValid;

    // 保存旧章节信息（redesign 时需要用于生成 prompt）
    const oldChaptersForRedesign = existingGeneration?.course?.chapters || [];

    if (existingGeneration?.course) {
      const chapterCount = existingGeneration.course.chapters.length;

      // 情况1：正常流程，已有章节且不需要重新设计
      if (chapterCount > 0 && !isRedesign) {
        logger.info(
          {
            courseId: existingGeneration.course.id,
            chapterCount,
            generationId: state.generationId,
          },
          "Course and chapters already exist, skipping planner",
        );
        return {
          status: GenerationStatus.WRITING,
        };
      }

      // 情况2：需要重新设计
      if (isRedesign) {
        logger.info(
          {
            courseId: existingGeneration.course.id,
            chapterCount,
            generationId: state.generationId,
          },
          "Redesigning outline based on review feedback",
        );

        // 删除旧章节和关联的 sections（course 保留，后续会更新）
        await prisma.section.deleteMany({
          where: {
            chapter: {
              courseId: existingGeneration.course.id,
            },
          },
        });
        await prisma.chapter.deleteMany({
          where: { courseId: existingGeneration.course.id },
        });

        // 注意：不清除 checkpoint，保留 research 结果
        // 只重置章节进度，writing 阶段会重新开始
        await prisma.tutorialGeneration.update({
          where: { id: state.generationId },
          data: {
            currentChapterIndex: 0,
            // 保留 courseId 关联，不删除 course
          },
        });

        // 保留 course，后续会在事务中更新标题和创建新章节
      } else {
        // 情况3：没有章节，course 保留，后续会在事务中填充章节
        logger.warn(
          {
            courseId: existingGeneration.course.id,
            generationId: state.generationId,
          },
          "Course exists but has no chapters, will create chapters in transaction",
        );
        // 不删除 course，保留用于后续填充章节
      }
    }

    const searchResults = await prisma.searchResult.findMany({
      where: { generationId: state.generationId },
      select: { title: true, url: true, snippet: true },
    });

    // 根据是否需要重新设计，选择不同的 prompt
    let prompt: string;
    if (isRedesign && reviewResult && oldChaptersForRedesign.length > 0) {
      // 使用已保存的旧章节信息进行重新设计
      prompt = createOutlineRevisionPrompt(
        state.topic,
        oldChaptersForRedesign.map((c) => ({
          order: c.order,
          title: c.title,
          description: c.description || "",
          keyPoints: (c.keyPoints as string[]) || [],
          estimatedReadTime: c.estimatedTime || 10,
        })),
        reviewResult,
        searchResults.map((r) => ({ title: r.title, snippet: r.snippet })),
      );
    } else {
      prompt = createOutlinePrompt(
        state.topic,
        searchResults.map((r) => ({
          title: r.title,
          url: r.url,
          snippet: r.snippet,
        })),
      );
    }

    // withStructuredOutput 直接返回解析后的数据
    const outline = (await llm.invoke(prompt)) as OutlineOutput;

    const parsed = outlineSchema.safeParse(outline);
    if (!parsed.success) {
      logger.error(
        { error: parsed.error, outline },
        "Outline validation failed",
      );
      throw new Error(`Invalid outline format: ${parsed.error.message}`);
    }

    let validatedOutline = parsed.data;

    if (validatedOutline.chapters.length === 0) {
      throw new Error("Outline contains no chapters");
    }

    // 方案 C：自动拆分预估时间 >10 分钟的章节
    validatedOutline = splitLongChapters(validatedOutline);

    logger.info(
      {
        originalChapterCount: parsed.data.chapters.length,
        splitChapterCount: validatedOutline.chapters.length,
        generationId: state.generationId,
      },
      "Chapter splitting completed"
    );

    const slug = state.topic
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "");

    const courseSlug = `${slug}-${state.generationId.slice(0, 8)}`;

    // 先检查是否已存在有效的 course（非 redesign 情况）
    const existingCourseCheck = await prisma.course.findUnique({
      where: { slug: courseSlug },
      include: { chapters: true },
    });

    if (
      existingCourseCheck &&
      existingCourseCheck.chapters.length > 0 &&
      !isRedesign
    ) {
      logger.info(
        {
          courseId: existingCourseCheck.id,
          slug: courseSlug,
          generationId: state.generationId,
          chapterCount: existingCourseCheck.chapters.length,
        },
        "Course with chapters already exists, skipping",
      );
      return {
        status: GenerationStatus.WRITING,
      };
    }

    // 使用事务确保幂等性：更新 course 并全量替换 chapters
    const course = await prisma.$transaction(async (tx) => {
      // 查找是否已存在相同 slug 的 course
      let existingCourse = await tx.course.findUnique({
        where: { slug: courseSlug },
        include: { chapters: true },
      });

      let courseId: string;
      logger.info(`existing course ${existingCourse?.slug || ""}`);
      if (existingCourse) {
        logger.info(
          {
            courseId: existingCourse.id,
            slug: courseSlug,
            generationId: state.generationId,
            chapterCount: existingCourse.chapters.length,
          },
          "Course exists, updating title and replacing chapters",
        );

        // 更新 course 标题
        const updatedCourse = await tx.course.update({
          where: { id: existingCourse.id },
          data: {
            title: state.topic,
            description: `AI生成的课程: ${state.topic}`,
          },
        });
        courseId = updatedCourse.id;

        // 删除所有旧章节（全量替换）
        if (existingCourse.chapters.length > 0) {
          await tx.section.deleteMany({
            where: { chapter: { courseId: existingCourse.id } },
          });
          await tx.chapter.deleteMany({
            where: { courseId: existingCourse.id },
          });
        }
      } else {
        logger.info(`Try to create course ${courseSlug}`);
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
        courseId = newCourse.id;
        logger.info(
          { courseId, slug: courseSlug, generationId: state.generationId },
          "Created new course",
        );
      }

      // 创建新 chapters
      for (const chapterOutline of validatedOutline.chapters) {
        const chapterSlug = `chapter-${chapterOutline.order}-${Date.now().toString(36)}`;

        await tx.chapter.create({
          data: {
            courseId: courseId,
            slug: chapterSlug,
            title: chapterOutline.title,
            description: chapterOutline.description,
            content: "",
            difficulty: "intermediate",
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
        data: { courseId: courseId },
      });

      return { id: courseId };
    });

    logger.info(
      {
        chapterCount: validatedOutline.chapters.length,
        courseId: course.id,
        generationId: state.generationId,
        isRedesign,
      },
      "Planning completed, chapters created in database",
    );

    return {
      status: GenerationStatus.WRITING,
      // 清除 reviewResult，这样 reviewer 会重新审阅新的大纲
      reviewResult: undefined,
    };
  } catch (error) {
    logger.error(
      { err: error, generationId: state.generationId },
      "Planner node failed",
    );
    throw error;
  }
}

/**
 * 自动拆分预估时间 >10 分钟的章节
 * 将长章节拆分为多个短章节，保持学习节奏
 */
function splitLongChapters(outline: OutlineOutput): OutlineOutput {
  const MAX_READ_TIME = 10; // 最大阅读时间（分钟）
  const MIN_READ_TIME = 5;  // 最小阅读时间（分钟）

  const splitChapters: OutlineChapter[] = [];
  let order = 1;

  for (const chapter of outline.chapters) {
    const readTime = chapter.estimatedReadTime;

    // 如果章节时长在合理范围内，保留原章节
    if (readTime <= MAX_READ_TIME) {
      splitChapters.push({
        ...chapter,
        order: order++,
      });
      continue;
    }

    // 计算需要拆分成几部分
    // 优先拆分为 6-8 分钟的子章节
    const numParts = Math.ceil(readTime / 8);
    const timePerPart = Math.round(readTime / numParts);

    // 将 keyPoints 分配到各个子章节
    const keyPoints = chapter.keyPoints;
    const pointsPerPart = Math.max(1, Math.ceil(keyPoints.length / numParts));

    for (let i = 0; i < numParts; i++) {
      const startIdx = i * pointsPerPart;
      const endIdx = Math.min(startIdx + pointsPerPart, keyPoints.length);
      const partKeyPoints = keyPoints.slice(startIdx, endIdx);

      // 生成子章节标题和描述
      let partTitle: string;
      let partDescription: string;

      if (numParts === 1) {
        partTitle = chapter.title;
        partDescription = chapter.description;
      } else if (i === 0) {
        partTitle = `${chapter.title} (上)`;
        partDescription = `${chapter.description} - 第一部分：${partKeyPoints[0] || '基础概念'}`;
      } else if (i === numParts - 1) {
        partTitle = `${chapter.title} (下)`;
        partDescription = `${chapter.description} - 最后部分：${partKeyPoints[0] || '进阶应用'}`;
      } else {
        partTitle = `${chapter.title} (${i + 1}/${numParts})`;
        partDescription = `${chapter.description} - 第${i + 1}部分：${partKeyPoints[0] || '深入讲解'}`;
      }

      splitChapters.push({
        order: order++,
        title: partTitle,
        description: partDescription,
        keyPoints: partKeyPoints,
        estimatedReadTime: Math.max(MIN_READ_TIME, Math.min(timePerPart, MAX_READ_TIME)),
      });
    }

    logger.info(
      {
        originalTitle: chapter.title,
        originalTime: readTime,
        splitCount: numParts,
        timePerPart,
      },
      "Split long chapter into parts"
    );
  }

  return { chapters: splitChapters };
}
