import "dotenv/config";
import { z } from "zod";
import { ValidationError } from "./errors.js";

const configSchema = z.object({
  app: z.object({
    port: z.number().default(3001),
  }),
  database: z.object({
    url: z.string().min(1, "DATABASE_URL is required"),
  }),
  redis: z.object({
    host: z.string().default("localhost"),
    port: z.number().default(6379),
  }),
  anthropic: z.object({
    apiKey: z.string().min(1, "ANTHROPIC_API_KEY is required"),
    model: z.string().default("claude-3-5-sonnet-20241022"),
    baseUrl: z.string().optional(),
    headers: z.record(z.string(), z.string()).default({}),
  }),
  logLevel: z.enum(["trace", "debug", "info", "warn", "error"]).default("info"),
  langsmith: z.object({
    apiKey: z.string().optional(),
    endpoint: z.string().optional(),
    project: z.string().optional(),
    tracingEnabled: z.boolean().default(true),
  }).default({
    tracingEnabled: true,
  }),
});

export type Config = z.infer<typeof configSchema>;

function loadConfig(): Config {
  const result = configSchema.safeParse({
    app: {
      port: process.env.PORT ? parseInt(process.env.PORT, 10) : undefined,
      apiKey: process.env.INTERNAL_API_KEY,
    },
    database: { url: process.env.DATABASE_URL },
    redis: {
      host: process.env.REDIS_HOST,
      port: process.env.REDIS_PORT
        ? parseInt(process.env.REDIS_PORT, 10)
        : undefined,
    },
    anthropic: {
      apiKey: process.env.ANTHROPIC_API_KEY,
      model: process.env.ANTHROPIC_MODEL,
      baseUrl: process.env.ANTHROPIC_BASE_URL,
      headers: process.env.ANTHROPIC_HEADERS
        ? JSON.parse(process.env.ANTHROPIC_HEADERS)
        : {
            "User-Agent":
              "claude-cli/1.0.77 (external, agent content pipeline)",
          },
    },
    logLevel: process.env.LOG_LEVEL,
    langsmith: {
      apiKey: process.env.LANGSMITH_API_KEY,
      endpoint: process.env.LANGSMITH_ENDPOINT,
      project: process.env.LANGSMITH_PROJECT,
      tracingEnabled: process.env.MOCK_LLM !== 'true' && process.env.LANGCHAIN_TRACING_V2 !== 'false',
    },
  });

  if (!result.success) {
    const issues = result.error.issues.map(
      (i) => `${i.path.join(".")}: ${i.message}`,
    );
    throw new ValidationError(`Config validation failed: ${issues.join(", ")}`);
  }

  // Configure LangSmith auto-tracing based on config
  if (result.data.langsmith.tracingEnabled) {
    process.env.LANGCHAIN_TRACING_V2 = 'true';
    if (result.data.langsmith.project) {
      process.env.LANGCHAIN_PROJECT = result.data.langsmith.project;
    }
    if (result.data.langsmith.apiKey) {
      process.env.LANGCHAIN_API_KEY = result.data.langsmith.apiKey;
    }
    if (result.data.langsmith.endpoint) {
      process.env.LANGCHAIN_ENDPOINT = result.data.langsmith.endpoint;
    }
  } else {
    process.env.LANGCHAIN_TRACING_V2 = 'false';
  }

  return result.data;
}

export const config = loadConfig();
