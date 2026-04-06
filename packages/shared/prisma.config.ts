import type { PrismaConfig } from "prisma";
import { config } from "dotenv";

// 加载 .env 文件
config();

export default {
  schema: "./prisma/schema.prisma",
  datasource: {
    url: process.env.DATABASE_URL,
  },
} satisfies PrismaConfig;
