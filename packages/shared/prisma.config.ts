import type { PrismaConfig } from "prisma";
import { config } from "dotenv";
import { resolve } from "path";

// 加载 .env 文件（从 monorepo 根目录）
config({ path: resolve(__dirname, "../../.env") });
config({ path: resolve(__dirname, ".env") });

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL environment variable is required");
}

export default {
  schema: "./prisma/schema.prisma",
  datasource: {
    url: databaseUrl,
  },
} satisfies PrismaConfig;
