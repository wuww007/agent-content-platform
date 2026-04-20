import { Client, RunTree } from 'langsmith';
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

export interface SpanOptions {
  name: string;
  inputs?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  parentRunId?: string;
}

export interface Span {
  end(outputs?: Record<string, unknown>, error?: Error): Promise<void>;
  getId(): string;
}

export async function withSpan<T>(
  options: SpanOptions,
  fn: (span: Span) => Promise<T>
): Promise<T> {
  const client = getLangSmithClient();
  if (!client) {
    // Tracing disabled - execute without tracing
    return fn({
      end: async () => {},
      getId: () => '',
    });
  }

  const runTree = new RunTree({
    name: options.name,
    run_type: 'chain',
    inputs: options.inputs || {},
    extra: options.metadata ? { metadata: options.metadata } : undefined,
    client,
  });

  if (options.parentRunId) {
    runTree.parent_run = options.parentRunId as unknown as RunTree;
  }

  await runTree.postRun();

  const span: Span = {
    async end(outputs, error) {
      if (error) {
        runTree.end({ error: error.message });
      } else {
        runTree.end({ outputs: outputs || {} });
      }
      await runTree.patchRun();
    },
    getId() {
      return runTree.id;
    },
  };

  try {
    const result = await fn(span);
    await span.end({ result });
    return result;
  } catch (error) {
    await span.end(undefined, error instanceof Error ? error : new Error(String(error)));
    throw error;
  }
}

export interface FeedbackOptions {
  runId: string;
  score?: number;
  comment?: string;
  key?: string;
  value?: number | boolean | string | object | null;
}

export async function sendFeedback(options: FeedbackOptions): Promise<void> {
  const client = getLangSmithClient();
  if (!client) {
    return;
  }

  await client.createFeedback(options.runId, options.key || 'user_feedback', {
    score: options.score,
    comment: options.comment,
    value: options.value,
  });
}
