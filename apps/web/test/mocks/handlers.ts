import { http, HttpResponse } from 'msw';
import { createGeneration } from './factories';

let statusResponse: any = createGeneration();
let generationsResponse: any[] = [];
let workerHealthy = true;

export function setStatusResponse(data: any) {
  statusResponse = data;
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
];
