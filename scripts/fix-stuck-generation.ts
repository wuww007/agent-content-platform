import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgresql://user:password@localhost:5432/ai_tutorial",
});
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const generationId = process.argv[2];
  if (!generationId) {
    console.error("Usage: npx tsx scripts/fix-stuck-generation.ts <generationId>");
    process.exit(1);
  }

  const generation = await prisma.tutorialGeneration.findUnique({
    where: { id: generationId },
    include: { course: { include: { chapters: true } } },
  });

  if (!generation) {
    console.error("Generation not found");
    process.exit(1);
  }

  if (!generation.course) {
    console.log("No course associated, nothing to fix.");
    await prisma.$disconnect();
    return;
  }

  await prisma.$transaction(async (tx) => {
    // 1. 删除未处理的重复 OUTLINE_REVIEW，只保留最新的一条
    const pendingOutlineReviews = await tx.generationReview.findMany({
      where: {
        generationId,
        stage: "OUTLINE_REVIEW",
        action: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (pendingOutlineReviews.length > 1) {
      const idsToDelete = pendingOutlineReviews.slice(1).map((r) => r.id);
      await tx.generationReview.deleteMany({
        where: { id: { in: idsToDelete } },
      });
      console.log(`Deleted ${idsToDelete.length} duplicate pending OUTLINE_REVIEW records.`);
    }

    // 2. 重置课程和所有章节为 OUTLINE 状态
    await tx.chapter.updateMany({
      where: { courseId: generation.course!.id },
      data: {
        aiGenerationStatus: "OUTLINE",
        content: "",
        originalContent: null,
        codeBlocks: null,
        validationIssues: null,
      },
    });

    await tx.course.update({
      where: { id: generation.course!.id },
      data: {
        aiGenerationStatus: "OUTLINE",
      },
    });

    // 3. 重置 generation 状态为 PENDING_REVIEW，并指向保留的 review
    const remainingReview = pendingOutlineReviews[0];
    await tx.tutorialGeneration.update({
      where: { id: generationId },
      data: {
        status: "PENDING_REVIEW",
        currentReviewStage: "OUTLINE_REVIEW",
        currentReviewId: remainingReview?.id || null,
        currentChapterIndex: 0,
      },
    });

    // 4. 删除 checkpoint，让 LangGraph 下次从当前状态重新计算
    await tx.langGraphCheckpoint.deleteMany({
      where: { threadId: generationId },
    });
  });

  console.log(`Fixed generation ${generationId}. Course and chapters reset to OUTLINE.`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
