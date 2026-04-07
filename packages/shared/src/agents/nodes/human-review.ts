import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient } from '@prisma/client';

let prisma: PrismaClient | undefined;

export function setHumanReviewPrisma(client: PrismaClient) {
  prisma = client;
}

export async function humanReviewNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Waiting for human review');

  if (!prisma) {
    throw new Error('Prisma client not set. Call setHumanReviewPrisma() before running the graph.');
  }

  // 更新所有章节状态为 READY
  await prisma.chapter.updateMany({
    where: { generationId: state.generationId },
    data: { aiGenerationStatus: 'READY' },
  });

  // This node is an interrupt point - execution pauses here
  return {};
}
