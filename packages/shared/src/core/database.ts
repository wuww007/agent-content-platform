import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { logger } from './logger.js';
import { config } from './config.js';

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
