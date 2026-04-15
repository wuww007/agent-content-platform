import { createOutlineLLM } from "../../core/llm-tools.js";
import {
  createOutlinePrompt,
  createOutlineRevisionPrompt,
} from "../prompts/planner.js";
import { TutorialGenState } from "../state.js";
import { logger } from "../../core/logger.js";
import {
  GenerationStatus,
  ChapterAIGenerationStatus,
  ReviewStage,
  SourceType,
} from "@prisma/client";
import {
  outlineSchema,
  OutlineOutput,
  OutlineChapter,
} from "../schemas/index.js";
import {
  getSearchResultsForPlanner,
  RESEARCH_CONFIG,
} from "@agent/shared/config";
import {
  getPrismaContext,
  hasPrismaContext,
} from "../../core/prisma-context.js";

export async function plannerNode(
  state: TutorialGenState,
): Promise<Partial<TutorialGenState>> {
  logger.info(
    { topic: state.topic, generationId: state.generationId },
    "Starting planner node",
  );

  if (!hasPrismaContext()) {
    throw new Error(
      "Prisma client not set. Call setPrismaContext() before running the graph.",
    );
  }

  try {
    // 幂等性检查：如果大纲已审核通过，直接跳到下一步
    // 同时检查 state 和数据库，确保 resume 后也能正确跳过
    const generationRecord =
      await getPrismaContext().tutorialGeneration.findUnique({
        where: { id: state.generationId },
        select: { outlineApproved: true },
      });

    if (state.outlineApproved || generationRecord?.outlineApproved) {
      logger.info(
        { generationId: state.generationId },
        "Outline already approved, skipping",
      );
      return { status: GenerationStatus.WRITING };
    }

    // 检查是否已有章节且需要审核
    const existingGeneration =
      await getPrismaContext().tutorialGeneration.findUnique({
        where: { id: state.generationId },
        include: { course: { include: { chapters: true } } },
      });

    // 检查是否来自人工审核的重新生成请求
    const isRedesign =
      !!state.reviewFeedback &&
      state.currentReviewStage === ReviewStage.OUTLINE_REVIEW;

    // 幂等性：如果已经存在同阶段的待审核记录，直接返回等待
    const existingPendingReview = await getPrismaContext().generationReview.findFirst({
      where: {
        generationId: state.generationId,
        stage: ReviewStage.OUTLINE_REVIEW,
        action: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (existingPendingReview) {
      logger.info(
        {
          generationId: state.generationId,
          reviewId: existingPendingReview.id,
        },
        "Pending OUTLINE_REVIEW already exists, skipping duplicate creation",
      );
      return {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.OUTLINE_REVIEW,
        pendingReviewId: existingPendingReview.id,
        reviewFeedback: undefined,
      };
    }

    if (
      existingGeneration?.course?.chapters &&
      existingGeneration.course.chapters.length > 0 &&
      !isRedesign
    ) {
      logger.info(
        {
          courseId: existingGeneration.course.id,
          chapterCount: existingGeneration.course.chapters.length,
          generationId: state.generationId,
        },
        "Course and chapters already exist, waiting for review",
      );
      // 创建审核记录等待人工审核
      const review = await createOutlineReview(
        state.generationId,
        existingGeneration.course.chapters.map((c) => ({
          order: c.order,
          title: c.title,
          description: c.description || "",
          keyPoints: c.keyPoints as string[],
          estimatedReadTime: c.estimatedTime,
        })),
      );
      return {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.OUTLINE_REVIEW,
        pendingReviewId: review.id,
      };
    }

    // 获取搜索结果（带可信度信息）
    const searchResults = await getSearchResultsForPlanner(
      state.generationId,
      RESEARCH_CONFIG.maxResultsForPlanner,
    );

    if (searchResults.length === 0) {
      throw new Error("No search results found for planning");
    }

    // 生成Prompt
    let prompt: string;
    if (isRedesign) {
      // 重新生成模式：使用反馈
      prompt = createOutlineRevisionPrompt(
        state.selectedScheme?.title || state.topic,
        [],
        {
          isValid: false,
          issues: [
            {
              type: "feedback",
              severity: "warning",
              description: state.reviewFeedback!,
              suggestion: state.reviewFeedback!,
            },
          ],
        },
        searchResults.map(
          (r: {
            title: string;
            snippet: string;
            isOfficial: boolean;
            sourceType: SourceType;
          }) => ({
            title: r.title,
            snippet: r.snippet,
            isOfficial: r.isOfficial,
            sourceType: r.sourceType,
          }),
        ),
        state.selectedScheme
          ? {
              title: state.selectedScheme.title,
              description: state.selectedScheme.description,
              targetAudience: state.selectedScheme.targetAudience,
              learningObjectives: state.selectedScheme.learningObjectives,
              estimatedDuration: state.selectedScheme.estimatedDuration,
              prerequisites: state.selectedScheme.prerequisites,
            }
          : undefined,
      );

      // 如果是重新生成，删除旧章节
      if (existingGeneration?.course) {
        await getPrismaContext().section.deleteMany({
          where: { chapter: { courseId: existingGeneration.course.id } },
        });
        await getPrismaContext().chapter.deleteMany({
          where: { courseId: existingGeneration.course.id },
        });
      }
    } else {
      // 正常生成模式，使用 selectedScheme 信息
      prompt = createOutlinePrompt(
        state.selectedScheme?.title || state.topic,
        searchResults.map(
          (r: {
            title: string;
            url: string;
            snippet: string;
            isOfficial: boolean;
            sourceType: SourceType;
            domainScore: number;
          }) => ({
            title: r.title,
            url: r.url,
            snippet: r.snippet,
            isOfficial: r.isOfficial,
            sourceType: r.sourceType,
            domainScore: r.domainScore,
            matchedSource: null,
          }),
        ),
        state.selectedScheme
          ? {
              title: state.selectedScheme.title,
              description: state.selectedScheme.description,
              targetAudience: state.selectedScheme.targetAudience,
              learningObjectives: state.selectedScheme.learningObjectives,
              estimatedDuration: state.selectedScheme.estimatedDuration,
              prerequisites: state.selectedScheme.prerequisites,
            }
          : undefined,
      );
    }

    const llm = createOutlineLLM();

    // 调用LLM生成大纲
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

    // 自动拆分预估时间 >10 分钟的章节
    validatedOutline = splitLongChapters(validatedOutline);

    logger.info(
      {
        originalChapterCount: parsed.data.chapters.length,
        splitChapterCount: validatedOutline.chapters.length,
        generationId: state.generationId,
      },
      "Chapter splitting completed",
    );

    // 创建课程和章节
    const slug = state.topic
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "");

    const courseSlug = `${slug}-${state.generationId.slice(0, 8)}`;

    const course = await getPrismaContext().$transaction(async (tx) => {
      // 查找或创建course
      const course = await tx.course.findUnique({
        where: { slug: courseSlug },
        include: { chapters: true },
      });

      let courseId: string;
      if (course) {
        logger.info({ courseId: course.id }, "Course exists, updating");
        const updated = await tx.course.update({
          where: { id: course.id },
          data: {
            title: state.topic,
            description: `AI生成的课程: ${state.topic}`,
            aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE,
          },
        });
        courseId = updated.id;

        // 删除旧章节
        if (course.chapters.length > 0) {
          await tx.section.deleteMany({
            where: { chapter: { courseId: course.id } },
          });
          await tx.chapter.deleteMany({
            where: { courseId: course.id },
          });
        }
      } else {
        const newCourse = await tx.course.create({
          data: {
            slug: courseSlug,
            title: state.topic,
            description: `AI生成的课程: ${state.topic}`,
            isPublished: false,
            order: 0,
            aiGenerationStatus: ChapterAIGenerationStatus.OUTLINE,
          },
        });
        courseId = newCourse.id;
      }

      // 创建新章节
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

      // 更新TutorialGeneration
      await tx.tutorialGeneration.update({
        where: { id: state.generationId },
        data: { courseId: courseId },
      });

      return { id: courseId };
    });

    // 创建人工审核记录
    const review = await createOutlineReview(
      state.generationId,
      validatedOutline.chapters,
    );

    logger.info(
      {
        chapterCount: validatedOutline.chapters.length,
        courseId: course.id,
        generationId: state.generationId,
        reviewId: review.id,
      },
      "Planning completed, pending outline review",
    );

    return {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.OUTLINE_REVIEW,
      pendingReviewId: review.id,
      reviewFeedback: undefined, // 清除反馈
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
 * 创建大纲审核记录
 */
async function createOutlineReview(
  generationId: string,
  chapters: Array<{
    order: number;
    title: string;
    description: string;
    keyPoints: string[];
    estimatedReadTime?: number;
  }>,
) {
  return getPrismaContext().generationReview.create({
    data: {
      generationId,
      stage: ReviewStage.OUTLINE_REVIEW,
      reviewData: {
        chapters: chapters.map((c) => ({
          order: c.order,
          title: c.title,
          description: c.description,
          keyPoints: c.keyPoints,
          estimatedReadTime: c.estimatedReadTime || 7,
        })),
        chapterCount: chapters.length,
      },
    },
  });
}

/**
 * 自动拆分预估时间 >10 分钟的章节
 */
function splitLongChapters(outline: OutlineOutput): OutlineOutput {
  const MAX_READ_TIME = 10;
  const MIN_READ_TIME = 5;

  const splitChapters: OutlineChapter[] = [];
  let order = 1;

  for (const chapter of outline.chapters) {
    const readTime = chapter.estimatedReadTime;

    if (readTime <= MAX_READ_TIME) {
      splitChapters.push({ ...chapter, order: order++ });
      continue;
    }

    const numParts = Math.ceil(readTime / 8);
    const timePerPart = Math.round(readTime / numParts);
    const keyPoints = chapter.keyPoints;
    const pointsPerPart = Math.max(1, Math.ceil(keyPoints.length / numParts));

    for (let i = 0; i < numParts; i++) {
      const startIdx = i * pointsPerPart;
      const endIdx = Math.min(startIdx + pointsPerPart, keyPoints.length);
      const partKeyPoints = keyPoints.slice(startIdx, endIdx);

      let partTitle: string;
      let partDescription: string;

      if (numParts === 1) {
        partTitle = chapter.title;
        partDescription = chapter.description;
      } else if (i === 0) {
        partTitle = `${chapter.title} (上)`;
        partDescription = `${chapter.description} - 第一部分：${partKeyPoints[0] || "基础概念"}`;
      } else if (i === numParts - 1) {
        partTitle = `${chapter.title} (下)`;
        partDescription = `${chapter.description} - 最后部分：${partKeyPoints[0] || "进阶应用"}`;
      } else {
        partTitle = `${chapter.title} (${i + 1}/${numParts})`;
        partDescription = `${chapter.description} - 第${i + 1}部分：${partKeyPoints[0] || "深入讲解"}`;
      }

      splitChapters.push({
        order: order++,
        title: partTitle,
        description: partDescription,
        keyPoints: partKeyPoints,
        estimatedReadTime: Math.max(
          MIN_READ_TIME,
          Math.min(timePerPart, MAX_READ_TIME),
        ),
      });
    }

    logger.info(
      {
        originalTitle: chapter.title,
        originalTime: readTime,
        splitCount: numParts,
      },
      "Split long chapter into parts",
    );
  }

  return { chapters: splitChapters };
}
