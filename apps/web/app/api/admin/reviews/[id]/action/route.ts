import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@agent/shared/db";
import { ReviewAction } from "@prisma/client";
import { Queue } from "bullmq";
import { assertNotGenerating } from "@/lib/generation-guard";

const redisConnection = {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379"),
};

const generationQueue = new Queue("tutorial-generation", {
  connection: redisConnection,
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const { action, comment, reviewerId = "system" } = body;

    // 支持 FORCE_RESUME 操作，用于手动触发已处理审核的流程继续
    if (action === "FORCE_RESUME") {
      return handleForceResume(id);
    }

    if (!action || !["APPROVE", "REJECT", "REGENERATE"].includes(action)) {
      return NextResponse.json(
        {
          error:
            "Invalid or missing action. Must be APPROVE, REJECT, or REGENERATE",
        },
        { status: 400 },
      );
    }

    // 获取审核记录
    const review = await prisma.generationReview.findUnique({
      where: { id },
      include: {
        generation: true,
      },
    });

    if (!review) {
      return NextResponse.json(
        { error: "Review record not found" },
        { status: 404 },
      );
    }

    if (review.action) {
      return NextResponse.json(
        { error: "Review already processed", currentAction: review.action },
        { status: 400 },
      );
    }

    // 检查课程是否正在生成中
    const generatingError = await assertNotGenerating({ generationId: review.generationId });
    if (generatingError) return generatingError;

    // 更新审核记录
    await prisma.generationReview.update({
      where: { id },
      data: {
        action: action as ReviewAction,
        comment: comment || null,
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
      },
    });

    // 触发工作流继续执行
    await generationQueue.add(
      "resume-generation",
      {
        generationId: review.generationId,
        reviewId: id,
        action,
      },
      {
        jobId: `${review.generationId}-resume-${Date.now()}`,
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5000,
        },
      },
    );

    return NextResponse.json({
      success: true,
      message: `Review ${action.toLowerCase()}d successfully`,
      reviewId: id,
      action,
      stage: review.stage,
    });
  } catch (error) {
    console.error("Review action failed:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

/**
 * 强制恢复流程 - 用于已处理但流程中断的审核记录
 */
async function handleForceResume(reviewId: string) {
  // 获取审核记录
  const review = await prisma.generationReview.findUnique({
    where: { id: reviewId },
    include: { generation: true },
  });

  if (!review) {
    return NextResponse.json(
      { error: "Review record not found" },
      { status: 404 },
    );
  }

  // 必须有 action 才能强制恢复
  if (!review.action) {
    return NextResponse.json(
      { error: "Cannot force resume: review not processed yet" },
      { status: 400 },
    );
  }

  // 检查当前状态
  const generation = review.generation;

  // 触发工作流继续执行 - FORCE_RESUME 总是创建新 job，使用时间戳确保唯一性
  const timestamp = Date.now();
  await generationQueue.add(
    "resume-generation",
    {
      generationId: generation.id,
      reviewId,
      action: review.action,
    },
    {
      jobId: `${generation.id}-resume-${reviewId}-force-${timestamp}`,
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 5000,
      },
    },
  );

  return NextResponse.json({
    success: true,
    message: "Force resume triggered successfully",
    reviewId,
    action: review.action,
    stage: review.stage,
  });
}
