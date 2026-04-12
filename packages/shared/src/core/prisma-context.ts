import { PrismaClient } from '@prisma/client';

// 全局 Prisma client 引用
let globalPrisma: PrismaClient | undefined;

/**
 * 设置全局 Prisma client
 * 所有 node 共享同一个 client
 */
export function setPrismaContext(client: PrismaClient): void {
  globalPrisma = client;
}

/**
 * 获取全局 Prisma client
 * @throws Error 如果 client 未设置
 */
export function getPrismaContext(): PrismaClient {
  if (!globalPrisma) {
    throw new Error(
      'Prisma client not set. Call setPrismaContext() before running the graph.'
    );
  }
  return globalPrisma;
}

/**
 * 检查 Prisma client 是否已设置
 */
export function hasPrismaContext(): boolean {
  return globalPrisma !== undefined;
}
