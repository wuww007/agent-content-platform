import { PrismaClient, Prisma } from '@prisma/client';
import { logger } from '../core/logger.js';

const logConfig: Prisma.LogLevel[] = process.env.NODE_ENV === 'development' ? ['query'] : [];

export const prisma = new PrismaClient({
  log: logConfig,
});

if (process.env.NODE_ENV === 'development') {
  prisma.$on('query', (e: Prisma.QueryEvent) => {
    logger.debug({ query: e.query, duration: e.duration }, 'Prisma query');
  });
}

export { PrismaClient, Prisma } from '@prisma/client';
