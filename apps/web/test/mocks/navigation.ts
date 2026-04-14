import { vi } from 'vitest';

export const mockPush = vi.fn();
export const mockRefresh = vi.fn();

export function resetNavigationMocks() {
  mockPush.mockClear();
  mockRefresh.mockClear();
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    back: vi.fn(),
    forward: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  useParams: () => ({}),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));
