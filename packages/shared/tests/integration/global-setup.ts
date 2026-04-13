import { setupIntegrationTests, teardownIntegrationTests } from './setup.js';

// 全局设置 - 在所有测试之前运行
export async function setup() {
  console.log('🔄 Setting up integration test environment...');
  // Ensure DATABASE_URL is set before any module imports config
  const testDbUrl = process.env.TEST_DATABASE_URL || 'postgresql://user:password@localhost:5432/agent_content_platform_test';
  process.env.DATABASE_URL = testDbUrl;
  await setupIntegrationTests();
  console.log('✅ Integration test environment ready');
}

// 全局清理 - 在所有测试之后运行
export async function teardown() {
  console.log('🧹 Cleaning up integration test environment...');
  await teardownIntegrationTests();
  console.log('✅ Integration test environment cleaned up');
}
