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

export async function mockGenerateCreate(
  page: Page,
  response: { generationId?: string; status?: string; message?: string; error?: string; details?: unknown[] },
  status = 200
) {
  await page.route('/api/generate', async (route) => {
    await route.fulfill({
      status,
      body: JSON.stringify(response),
      contentType: 'application/json',
    });
  });
}

export async function mockClarificationSubmit(
  page: Page,
  id: string,
  response: { success?: boolean; message?: string; error?: string },
  status = 200
) {
  await page.route(`/api/generations/${id}/clarification`, async (route) => {
    await route.fulfill({
      status,
      body: JSON.stringify(response),
      contentType: 'application/json',
    });
  });
}

export async function mockSchemeSelect(
  page: Page,
  id: string,
  response: { success?: boolean; message?: string; error?: string },
  status = 200
) {
  await page.route(`/api/generations/${id}/clarification/select`, async (route) => {
    await route.fulfill({
      status,
      body: JSON.stringify(response),
      contentType: 'application/json',
    });
  });
}

export async function mockSubmitReview(
  page: Page,
  id: string,
  response: { success?: boolean; message?: string; error?: string },
  status = 200
) {
  await page.route(`/api/review/${id}/submit-review`, async (route) => {
    await route.fulfill({
      status,
      body: JSON.stringify(response),
      contentType: 'application/json',
    });
  });
}

export async function mockRetryTask(
  page: Page,
  id: string,
  response: { success?: boolean; message?: string; error?: string },
  status = 200
) {
  await page.route(`/api/retry/${id}`, async (route) => {
    await route.fulfill({
      status,
      body: JSON.stringify(response),
      contentType: 'application/json',
    });
  });
}

export async function mockDeleteGeneration(
  page: Page,
  id: string,
  response: { success?: boolean; error?: string },
  status = 200
) {
  await page.route(`/api/generations/${id}`, async (route) => {
    await route.fulfill({
      status,
      body: JSON.stringify(response),
      contentType: 'application/json',
    });
  });
}

export async function mockAdminReviewAction(
  page: Page,
  id: string,
  response: { success?: boolean; message?: string; error?: string },
  status = 200
) {
  await page.route(`/api/admin/reviews/${id}/action`, async (route) => {
    await route.fulfill({
      status,
      body: JSON.stringify(response),
      contentType: 'application/json',
    });
  });
}

export async function mockGenerationStatusSequence(
  page: Page,
  id: string,
  responses: Array<{ status: number; body: unknown }>
) {
  let callIndex = 0;
  await page.route(`/api/status/${id}`, async (route) => {
    const res = responses[Math.min(callIndex, responses.length - 1)];
    callIndex++;
    await route.fulfill({
      status: res.status,
      body: JSON.stringify(res.body),
      contentType: 'application/json',
    });
  });
}
