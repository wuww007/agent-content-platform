import { mockDeep, mockReset, DeepMockProxy } from 'vitest-mock-extended';
import { PrismaClient } from '@prisma/client';
import { vi } from 'vitest';

// Deep mock for PrismaClient
export const prismaMock = mockDeep<PrismaClient>();

// Helper to reset mocks between tests
export function resetPrismaMock() {
  mockReset(prismaMock);
}

// Type for the mocked prisma
export type MockPrisma = DeepMockProxy<PrismaClient>;

// Helper to create mock transaction
export function mockTransaction<T>(result: T): Promise<T> {
  return Promise.resolve(result);
}
