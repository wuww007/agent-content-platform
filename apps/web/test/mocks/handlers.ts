import { http, HttpResponse } from 'msw';
import { createGeneration } from './factories';

let statusResponse: any = createGeneration();
let statusResponseQueue: any[] = [];
let generationsResponse: any[] = [];
let workerHealthy = true;
let reviewResponse: any = null;

export function setReviewResponse(data: any) {
  reviewResponse = data;
}

export function setStatusResponse(data: any) {
  statusResponse = data;
  statusResponseQueue = [];
}

export function setStatusResponseQueue(queue: any[]) {
  statusResponseQueue = queue;
}

export function setGenerationsResponse(data: any[]) {
  generationsResponse = data;
}

export function setWorkerHealthy(healthy: boolean) {
  workerHealthy = healthy;
}

export const handlers = [
  http.get('/api/generations', () => {
    return HttpResponse.json({ generations: generationsResponse });
  }),

  http.get('/api/health/worker', () => {
    if (workerHealthy) {
      return HttpResponse.json({ workers: 2 });
    }
    return new HttpResponse(null, { status: 503 });
  }),

  http.get('/api/status/:id', () => {
    if (statusResponseQueue.length > 0) {
      const response = statusResponseQueue.shift();
      return HttpResponse.json(response);
    }
    return HttpResponse.json(statusResponse);
  }),

  http.post('/api/generate', () => {
    return HttpResponse.json({ generationId: 'gen-new' });
  }),

  http.post('/api/generations/:id/clarification', async () => {
    return HttpResponse.json({ success: true });
  }),

  http.post('/api/generations/:id/clarification/select', async () => {
    return HttpResponse.json({ success: true });
  }),

  http.post('/api/generations/:id/clarification/regenerate', async () => {
    return HttpResponse.json({ success: true });
  }),

  http.post('/api/review/:id/submit-review', async () => {
    return HttpResponse.json({ success: true });
  }),

  http.post('/api/retry/:id', async () => {
    return HttpResponse.json({ message: '重试成功' });
  }),

  http.delete('/api/generations/:id', () => {
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('/api/admin/reviews/:id', () => {
    if (!reviewResponse) {
      return new HttpResponse(null, { status: 404 });
    }
    return HttpResponse.json({ review: reviewResponse });
  }),

  http.get('/api/admin/reviews', () => {
    return HttpResponse.json({ reviews: [] });
  }),

  http.post('/api/admin/reviews/:id/action', async () => {
    return HttpResponse.json({ success: true });
  }),
];
