import { prisma } from '@agent/shared/db';

export async function getReviewIdByGeneration(generationId: string): Promise<string | null> {
  const review = await prisma.generationReview.findFirst({
    where: { generationId },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  return review?.id ?? null;
}
