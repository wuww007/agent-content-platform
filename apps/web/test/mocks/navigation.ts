import { vi } from 'vitest';

export const mockPush = vi.fn();
export let mockParams: Record<string, string> = {};

export function setMockParams(params: Record<string, string>) {
  mockParams = params;
}

export function resetNavigationMocks() {
  mockPush.mockClear();
  mockParams = {};
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  useParams: () => mockParams,
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));
