import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const connectionString = process.env.DATABASE_URL;

// 使用全局变量避免热重载时重复实例化
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  if (!connectionString) {
    // 构建时可能没有 DATABASE_URL，返回一个延迟初始化的 client
    console.warn('DATABASE_URL not set, PrismaClient will not work properly');
    // 使用一个无效的连接字符串，实际查询会失败，但构建可以通过
    const pool = new Pool({ connectionString: 'postgresql://user:pass@localhost:5432/db' });
    const adapter = new PrismaPg(pool);
    return new PrismaClient({ adapter });
  }

  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export { PrismaClient, Prisma } from '@prisma/client';
