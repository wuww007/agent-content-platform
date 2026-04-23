import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { setMaxListeners } from 'events';
import { logger } from './logger.js';
import { config } from './config.js';

// Prisma pg adapter 并发查询时可能在同一 AbortSignal 上注册超过 10 个监听器
// 调高限制避免 MaxListenersExceededWarning 噪音
const OriginalAbortController = globalThis.AbortController;
(globalThis as any).AbortController = function (...args: any[]) {
  const ctrl = new (OriginalAbortController as any)(...args);
  try {
    setMaxListeners(50, ctrl.signal);
  } catch { /* ignore if signal doesn't support setMaxListeners */ }
  return ctrl;
};
(globalThis as any).AbortController.prototype = OriginalAbortController.prototype;

const pool = new Pool({ connectionString: config.database.url });
const adapter = new PrismaPg(pool);

const logConfig: Prisma.LogLevel[] = process.env.NODE_ENV === 'development' ? ['query'] : [];

export const prisma = new PrismaClient({
  adapter,
  log: logConfig,
});

if (process.env.NODE_ENV === 'development') {
  prisma.$on('query', (e: Prisma.QueryEvent) => {
    logger.debug({ query: e.query, duration: e.duration }, 'Prisma query');
  });
}
