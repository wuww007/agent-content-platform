import { Page } from '@playwright/test';

export async function mockWorkerHealthy(page: Page, count = 2) {
  await page.route('/api/health/worker', async (route) => {
    await route.fulfill({
      status: 200,
      body: JSON.stringify({ workers: count }),
      contentType: 'application/json',
    });
  });
}

export async function mockWorkerUnhealthy(page: Page) {
  await page.route('/api/health/worker', async (route) => {
    await route.fulfill({ status: 503 });
  });
}

export async function mockGenerationsList(page: Page, generations: unknown[]) {
  await page.route('/api/generations', async (route) => {
    await route.fulfill({
      status: 200,
      body: JSON.stringify({ generations }),
      contentType: 'application/json',
    });
  });
}

export async function mockGenerationStatus(page: Page, id: string, data: unknown) {
  await page.route(`/api/status/${id}`, async (route) => {
    await route.fulfill({
      status: 200,
      body: JSON.stringify(data),
      contentType: 'application/json',
    });
  });
}

export async function mockApiRoutes(
  page: Page,
  handlers: { url: string | RegExp; status?: number; body?: unknown }[]
) {
  for (const h of handlers) {
    await page.route(h.url, async (route) => {
      await route.fulfill({
        status: h.status ?? 200,
        body: h.body ? JSON.stringify(h.body) : '{}',
        contentType: 'application/json',
      });
    });
  }
}
