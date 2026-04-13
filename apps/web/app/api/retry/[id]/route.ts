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
];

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

    // 根据 restartFrom 决定清理哪些数据
    await prisma.$transaction(async (tx) => {
      // 1. 清除 checkpoint
      await tx.langGraphCheckpoint.deleteMany({
        where: { threadId: id },
      });

      // 2. 如果从 RESEARCHING 开始，清理 searchResults
      if (restartFrom === GenerationStatus.RESEARCHING) {
        await tx.searchResult.deleteMany({
          where: { generationId: id },
        });
      }

      // 3. 如果从 PLANNING 或更早开始，且需要重新规划
      if (restartFrom === GenerationStatus.RESEARCHING || restartFrom === GenerationStatus.PLANNING) {
        // 删除 sections、chapters 和 course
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

      // 4. 如果从 WRITING 开始，保留大纲但清理章节内容
      if (restartFrom === GenerationStatus.WRITING && generation.course) {
        await tx.section.deleteMany({
          where: { chapter: { courseId: generation.course.id } },
        });
        await tx.chapter.updateMany({
          where: { courseId: generation.course.id },
          data: {
            content: '',
            originalContent: null as unknown as undefined,
            codeBlocks: null as unknown as undefined,
            aiGenerationStatus: 'OUTLINE' as const,
          },
        });
      }

      // 5. 更新 generation 状态
      await tx.tutorialGeneration.update({
        where: { id },
        data: {
          status: restartFrom,
          currentChapterIndex: 0,
          courseId: restartFrom === GenerationStatus.RESEARCHING || restartFrom === GenerationStatus.PLANNING
            ? null
            : generation.courseId,
        },
      });
    });

    // 将任务重新添加到队列
    await generationQueue.add(
      'generate-tutorial',
      {
        generationId: id,
        topic: generation.topic,
        targetAudience: generation.targetAudience,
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
