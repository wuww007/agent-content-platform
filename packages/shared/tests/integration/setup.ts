import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { logger } from '../../src/core/logger.js';

// 测试数据库配置
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://user:password@localhost:5432/agent_content_platform_test';

// 解析数据库连接信息
function parseDatabaseUrl(url: string) {
  const match = url.match(/postgresql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/(.+)/);
  if (!match) {
    throw new Error('Invalid database URL format');
  }
  return {
    user: match[1],
    password: match[2],
    host: match[3],
    port: parseInt(match[4], 10),
    database: match[5],
  };
}

const dbConfig = parseDatabaseUrl(TEST_DATABASE_URL);

// 数据库可用性缓存
let isDatabaseAvailable: boolean | null = null;

// 创建测试用的 Prisma Client（延迟初始化）
let testPrismaInstance: PrismaClient | null = null;
let testPool: Pool | null = null;

export function getTestPrisma(): PrismaClient {
  if (!testPrismaInstance) {
    testPool = new Pool({ connectionString: TEST_DATABASE_URL });
    const testAdapter = new PrismaPg(testPool);
    testPrismaInstance = new PrismaClient({
      adapter: testAdapter,
    } as Prisma.PrismaClientOptions);
  }
  return testPrismaInstance;
}

export const testPrisma = new Proxy({} as PrismaClient, {
  get(target, prop) {
    return getTestPrisma()[prop as keyof PrismaClient];
  },
});

// 检查 PostgreSQL 服务器是否可连接（不指定数据库）
async function checkPostgresServer(): Promise<boolean> {
  try {
    const pool = new Pool({
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      password: dbConfig.password,
      database: 'postgres', // 连接到默认的 postgres 数据库
    });
    await pool.query('SELECT 1');
    await pool.end();
    return true;
  } catch {
    return false;
  }
}

// 创建测试数据库（如果不存在）
async function createTestDatabase(): Promise<void> {
  const pool = new Pool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: 'postgres',
  });

  try {
    // 检查数据库是否已存在
    const result = await pool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbConfig.database]
    );

    if (result.rowCount === 0) {
      // 数据库不存在，创建它
      logger.info(`Creating test database: ${dbConfig.database}`);
      // 使用模板数据库 template0 创建，避免并发问题
      await pool.query(`CREATE DATABASE "${dbConfig.database}"`);
      logger.info(`Test database created successfully`);
    } else {
      logger.info(`Test database already exists: ${dbConfig.database}`);
    }
  } finally {
    await pool.end();
  }
}

// 运行数据库迁移
function runMigrations(): void {
  try {
    logger.info('Running database migrations...');
    // 自动推断 Prisma schema 路径（支持从 monorepo 子包运行）
    const possibleSchemaPaths = [
      path.resolve(process.cwd(), 'prisma/schema.prisma'),
      path.resolve(process.cwd(), '../shared/prisma/schema.prisma'),
      path.resolve(process.cwd(), '../../packages/shared/prisma/schema.prisma'),
    ];
    const schemaPath = possibleSchemaPaths.find((p) => fs.existsSync(p));
    if (!schemaPath) {
      throw new Error(
        `Could not find prisma/schema.prisma. Checked: ${possibleSchemaPaths.join(', ')}`
      );
    }
    // 自动推断 Prisma config 路径
    const possibleConfigPaths = [
      path.resolve(process.cwd(), 'prisma.config.ts'),
      path.resolve(process.cwd(), '../shared/prisma.config.ts'),
      path.resolve(process.cwd(), '../../packages/shared/prisma.config.ts'),
    ];
    const configPath = possibleConfigPaths.find((p) => fs.existsSync(p));
    const configArg = configPath ? ` --config "${configPath}"` : '';

    execSync(`npx prisma migrate deploy --schema "${schemaPath}"${configArg}`, {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: 'pipe',
      cwd: process.cwd(),
    });
    logger.info('Database migrations completed successfully');
  } catch (error) {
    logger.error({ err: error }, 'Failed to run migrations');
    throw new Error(
      'Failed to run database migrations. ' +
      'Ensure migrations exist by running: npx prisma migrate dev'
    );
  }
}

// 检查数据库是否可用（包括表结构）
async function checkDatabaseAvailable(): Promise<boolean> {
  if (isDatabaseAvailable !== null) {
    return isDatabaseAvailable;
  }

  try {
    const prisma = getTestPrisma();
    await prisma.$connect();
    // 尝试查询一个表来验证迁移是否已应用
    await prisma.$queryRaw`SELECT 1 FROM "TutorialGeneration" LIMIT 1`;
    await prisma.$disconnect();
    isDatabaseAvailable = true;
    return true;
  } catch {
    isDatabaseAvailable = false;
    return false;
  }
}

// 清理数据库（按依赖顺序删除数据）
export async function cleanDatabase() {
  const prisma = getTestPrisma();
  await prisma.$transaction([
    prisma.section.deleteMany(),
    prisma.searchResult.deleteMany(),
    prisma.generationReview.deleteMany(),
    prisma.chapter.deleteMany(),
    prisma.course.deleteMany(),
    prisma.langGraphCheckpoint.deleteMany(),
    prisma.tutorialGeneration.deleteMany(),
  ]);
}

// 全局测试设置
export async function setupIntegrationTests() {
  // 1. 检查 PostgreSQL 服务器
  const serverAvailable = await checkPostgresServer();
  if (!serverAvailable) {
    throw new Error(
      `Cannot connect to PostgreSQL server at ${dbConfig.host}:${dbConfig.port}. ` +
      'Please ensure PostgreSQL is running. ' +
      'You can start it with: docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:15'
    );
  }

  // 2. 自动创建测试数据库
  try {
    await createTestDatabase();
  } catch (error) {
    logger.error({ err: error }, 'Failed to create test database');
    throw new Error(
      `Failed to create test database "${dbConfig.database}". ` +
      'Please check your database permissions.'
    );
  }

  // 3. 自动运行迁移
  try {
    runMigrations();
  } catch (error) {
    throw error;
  }

  // 4. 连接到测试数据库
  try {
    const prisma = getTestPrisma();
    await prisma.$connect();
    logger.info('Connected to test database successfully');
  } catch (error) {
    logger.error({ err: error }, 'Failed to connect to test database');
    throw error;
  }
}

// 全局测试清理
export async function teardownIntegrationTests() {
  if (testPrismaInstance) {
    await testPrismaInstance.$disconnect();
    testPrismaInstance = null;
  }
  if (testPool) {
    await testPool.end();
    testPool = null;
  }
  logger.info('Disconnected from test database');
}

// 重置数据库（删除并重新创建）- 用于完全重置
export async function resetDatabase(): Promise<void> {
  const pool = new Pool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: 'postgres',
  });

  try {
    logger.info(`Dropping test database: ${dbConfig.database}`);
    // 终止现有连接
    await pool.query(`
      SELECT pg_terminate_backend(pg_stat_activity.pid)
      FROM pg_stat_activity
      WHERE pg_stat_activity.datname = $1
        AND pid <> pg_backend_pid()
    `, [dbConfig.database]);

    // 删除数据库
    await pool.query(`DROP DATABASE IF EXISTS "${dbConfig.database}"`);

    // 重新创建
    await pool.query(`CREATE DATABASE "${dbConfig.database}"`);
    logger.info('Test database reset successfully');
  } finally {
    await pool.end();
  }

  // 重新运行迁移
  runMigrations();
}
