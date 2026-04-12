import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { vi } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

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

// 检查 PostgreSQL 服务器是否可连接
async function checkPostgresServer(): Promise<boolean> {
  try {
    const pool = new Pool({
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      password: dbConfig.password,
      database: 'postgres',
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
    const result = await pool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbConfig.database]
    );

    if (result.rowCount === 0) {
      console.log(`Creating test database: ${dbConfig.database}`);
      await pool.query(`CREATE DATABASE "${dbConfig.database}"`);
      console.log('Test database created successfully');
    }
  } finally {
    await pool.end();
  }
}

// 运行数据库迁移
function runMigrations(): void {
  try {
    console.log('Running database migrations...');
    // 指向 packages/shared 目录，因为 prisma schema 在那里
    const sharedPackagePath = resolve(__dirname, '../../../../packages/shared');
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: 'pipe',
      cwd: sharedPackagePath,
    });
    console.log('Database migrations completed successfully');
  } catch (error) {
    console.error('Migration error:', error);
    throw new Error(
      'Failed to run database migrations. ' +
      'Ensure migrations exist by running: npx prisma migrate dev'
    );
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

// 全局 mockInvoke，供测试文件导入使用
export const mockInvoke = vi.fn();

// 全局测试设置
export async function setupIntegrationTests() {
  // 1. 检查 PostgreSQL 服务器
  const serverAvailable = await checkPostgresServer();
  if (!serverAvailable) {
    throw new Error(
      `Cannot connect to PostgreSQL server at ${dbConfig.host}:${dbConfig.port}. ` +
      'Please ensure PostgreSQL is running.'
    );
  }

  // 2. 创建测试数据库
  await createTestDatabase();

  // 3. 运行迁移
  runMigrations();

  // 4. 连接到测试数据库
  const prisma = getTestPrisma();
  await prisma.$connect();
  console.log('Connected to test database successfully');

  // 5. 设置模型工厂 mock（必须在连接到数据库后，确保 @agent/shared 已加载）
  const { setModelFactory } = await import('@agent/shared');
  setModelFactory(() => ({
    invoke: mockInvoke,
  }));
  console.log('Model factory mock set up');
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
  console.log('Disconnected from test database');
}
