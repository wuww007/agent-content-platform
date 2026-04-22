import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { GenerationStatus } from '@prisma/client';
import { Queue } from 'bullmq';
import { assertNotGenerating } from '@/lib/generation-guard';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

// 有效的重试起始状态
const validRestartStatuses: GenerationStatus[] = [
  GenerationStatus.RESEARCHING,
  GenerationStatus.PLANNING,
  GenerationStatus.WRITING,
  GenerationStatus.VALIDATING,
  GenerationStatus.GENERATING_EXERCISES,
];

function createCheckpointState(
  generation: {
    id: string;
    topic: string;
    targetAudience: string;
    skillDescription: string | null;
    currentChapterIndex: number | null;
    selectedScheme: unknown;
    proposedSchemes: unknown;
    clarificationAnswers: unknown;
    clarificationQuestions: unknown;
  },
  status: GenerationStatus
) {
  const isExerciseOnly = status === GenerationStatus.GENERATING_EXERCISES;
  return {
    ts: new Date().toISOString(),
    channel_values: {
      generationId: generation.id,
      topic: generation.topic,
      targetAudience: generation.targetAudience,
      skillDescription: generation.skillDescription,
      status,
      currentChapterIndex: generation.currentChapterIndex || 0,
      researchApproved: isExerciseOnly ? true : status !== GenerationStatus.RESEARCHING,
      outlineApproved: isExerciseOnly || status === GenerationStatus.WRITING || status === GenerationStatus.VALIDATING,
      chaptersApproved: isExerciseOnly ? true : status === GenerationStatus.VALIDATING ? true : undefined,
      exercisesApproved: isExerciseOnly ? true : undefined,
      selectedScheme: generation.selectedScheme,
      proposedSchemes: generation.proposedSchemes,
      clarificationAnswers: generation.clarificationAnswers,
      clarificationQuestions: generation.clarificationQuestions,
    },
    channel_versions: {},
    versions_seen: {},
    pending_sends: [],
    v: 1,
    id: generation.id,
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const { restartFrom } = body;

    // 验证 restartFrom 参数
    if (!restartFrom || !validRestartStatuses.includes(restartFrom as GenerationStatus)) {
      return NextResponse.json(
        { error: '无效的重试起始状态' },
        { status: 400 }
      );
    }

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
      include: { course: { include: { chapters: true } } },
    });

    if (!generation) {
      return NextResponse.json(
        { error: '任务不存在' },
        { status: 404 }
      );
    }

    // 检查任务状态
    if (generation.status !== GenerationStatus.FAILED) {
      return NextResponse.json(
        { error: '只能重试失败的任务' },
        { status: 400 }
      );
    }

    // 检查课程是否正在生成中
    if (generation.courseId) {
      const generatingError = await assertNotGenerating({ courseId: generation.courseId });
      if (generatingError) return generatingError;
    }

    // 检查是否已有进行中的任务
    const existingJob = await generationQueue.getJob(id);
    if (existingJob) {
      const state = await existingJob.getState();
      if (state === 'active' || state === 'waiting') {
        return NextResponse.json(
          { error: '任务正在处理中，请稍后再试' },
          { status: 409 }
        );
      }
      // 移除已完成/失败的旧任务
      await existingJob.remove();
    }

    // 构建新的 checkpoint 状态（用于 WRITING/VALIDATING 恢复进度）
    const checkpointState = createCheckpointState(generation, restartFrom);

    // 根据 restartFrom 决定清理哪些数据
    await prisma.$transaction(async (tx) => {
      // 1. 清除旧 checkpoint 并写入新状态
      await tx.langGraphCheckpoint.deleteMany({
        where: { threadId: id },
      });
      await tx.langGraphCheckpoint.create({
        data: {
          threadId: id,
          state: JSON.stringify(checkpointState),
        },
      });

      // 2. 如果从 RESEARCHING 开始，清理 searchResults
      if (restartFrom === GenerationStatus.RESEARCHING) {
        await tx.searchResult.deleteMany({
          where: { generationId: id },
        });
      }

      // 3. 如果从 PLANNING 或更早开始，删除 course/chapters/sections
      if (restartFrom === GenerationStatus.RESEARCHING || restartFrom === GenerationStatus.PLANNING) {
        if (generation.course) {
          await tx.section.deleteMany({
            where: { chapter: { courseId: generation.course.id } },
          });
          await tx.chapter.deleteMany({
            where: { courseId: generation.course.id },
          });
          await tx.course.delete({
            where: { id: generation.course.id },
          });
        }
      }

      // 4. 如果从 WRITING 开始，保留大纲但清理失败章节及之后的内容
      if (restartFrom === GenerationStatus.WRITING && generation.course) {
        const chapters = await tx.chapter.findMany({
          where: { courseId: generation.course.id },
          orderBy: { order: 'asc' },
        });

        const failedChapterIndex = generation.currentChapterIndex || 0;
        const chaptersToReset = chapters.slice(failedChapterIndex);
        const chapterIdsToReset = chaptersToReset.map((c) => c.id);

        if (chapterIdsToReset.length > 0) {
          await tx.section.deleteMany({
            where: { chapterId: { in: chapterIdsToReset } },
          });
          await tx.chapter.updateMany({
            where: { id: { in: chapterIdsToReset } },
            data: {
              aiGenerationStatus: 'OUTLINE' as const,
            },
          });
        }
      }

      // 5. 如果从 VALIDATING 开始，不删除数据，只重置 checkpoint
      // (VALIDATING 重试不需要额外数据清理)

      // 6. WRITING/VALIDATING 重试时，重置 course 的生成状态，避免按钮被禁用
      if (
        generation.course &&
        (restartFrom === GenerationStatus.WRITING ||
          restartFrom === GenerationStatus.VALIDATING)
      ) {
        await tx.course.update({
          where: { id: generation.course.id },
          data: { aiGenerationStatus: 'OUTLINE' as const },
        });
      }

      // 7. 更新 generation 状态
      const updateData: Record<string, unknown> = {
        status: restartFrom,
        errorMessage: null,
      };

      // WRITING/VALIDATING 保持 currentChapterIndex 不变（从失败处继续）
      // RESEARCHING/PLANNING 重置为 0（从头开始）
      if (
        restartFrom === GenerationStatus.WRITING ||
        restartFrom === GenerationStatus.VALIDATING
      ) {
        updateData.currentChapterIndex = generation.currentChapterIndex || 0;
      } else {
        updateData.currentChapterIndex = 0;
      }

      // RESEARCHING/PLANNING 删除 course 关联
      if (
        restartFrom === GenerationStatus.RESEARCHING ||
        restartFrom === GenerationStatus.PLANNING
      ) {
        updateData.courseId = null;
      }

      // 重置阶段通过标记
      if (restartFrom === GenerationStatus.RESEARCHING) {
        updateData.researchApproved = false;
        updateData.outlineApproved = false;
        updateData.chaptersApproved = false;
        updateData.exercisesApproved = false;
      } else if (restartFrom === GenerationStatus.PLANNING) {
        updateData.outlineApproved = false;
        updateData.chaptersApproved = false;
        updateData.exercisesApproved = false;
      }

      await tx.tutorialGeneration.update({
        where: { id },
        data: updateData,
      });
    });

    // 将任务重新添加到队列
    await generationQueue.add(
      'generate-tutorial',
      {
        generationId: id,
        topic: generation.topic,
        targetAudience: generation.targetAudience,
        skillDescription: generation.skillDescription,
      },
      {
        jobId: id,
      }
    );

    return NextResponse.json({
      success: true,
      message: `任务已重启，从 ${restartFrom} 阶段开始`,
      restartFrom,
    });
  } catch (error) {
    console.error('Failed to retry generation:', error);
    return NextResponse.json(
      { error: '重试失败' },
      { status: 500 }
    );
  }
}
