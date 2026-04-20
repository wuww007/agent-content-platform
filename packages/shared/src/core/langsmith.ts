import { Client } from 'langsmith';
import { config } from './config.js';

let clientInstance: Client | null = null;

export function getLangSmithClient(): Client | null {
  if (!config.langsmith.tracingEnabled) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = new Client({
      apiKey: config.langsmith.apiKey,
      apiUrl: config.langsmith.endpoint,
    });
  }
  return clientInstance;
}

export function resetLangSmithClient(): void {
  clientInstance = null;
}

export function isLangSmithEnabled(): boolean {
  return config.langsmith.tracingEnabled;
}
