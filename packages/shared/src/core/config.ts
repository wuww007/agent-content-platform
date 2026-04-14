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
  serper: z.object({
    apiKey: z.string().min(1, "SERPER_API_KEY is required"),
  }),
  logLevel: z.enum(["trace", "debug", "info", "warn", "error"]).default("info"),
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
      apiKey:
        process.env.ANTHROPIC_API_KEY ||
        "sk-kimi-oMNL2wFon2KDYwOVQ9t2tmvtDOftacTI6eIDtAjBE0PGU3kOjGXlObVnpVMInAHj",
      model: process.env.ANTHROPIC_MODEL || "kimi-for-coding",
      baseUrl: process.env.ANTHROPIC_BASE_URL || "https://api.kimi.com/coding/",
      headers: process.env.ANTHROPIC_HEADERS
        ? JSON.parse(process.env.ANTHROPIC_HEADERS)
        : {
            "User-Agent":
              "claude-cli/1.0.77 (external, agent content pipeline)",
          },
    },
    serper: {
      apiKey:
        process.env.SERPER_API_KEY ||
        "22ac851c5a0c0e57868cf54c9b776d35820ee0be",
    },
    logLevel: process.env.LOG_LEVEL,
  });

  if (!result.success) {
    const issues = result.error.issues.map(
      (i) => `${i.path.join(".")}: ${i.message}`,
    );
    throw new ValidationError(`Config validation failed: ${issues.join(", ")}`);
  }

  return result.data;
}

export const config = loadConfig();
