# 构建阶段
FROM node:20-alpine AS builder

WORKDIR /app

# 安装依赖
RUN apk add --no-cache libc6-compat

# 复制 package.json
COPY package*.json ./
COPY turbo.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY apps/web/package*.json ./apps/web/
COPY apps/worker/package*.json ./apps/worker/

# 安装依赖
RUN npm ci

# 复制源代码
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
COPY apps/worker ./apps/worker

# 生成 Prisma Client
RUN npm run db:generate

# 构建
RUN npm run build

# 生产阶段
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

# 安装生产依赖
RUN apk add --no-cache libc6-compat

# 复制构建产物
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/turbo.json ./
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/prisma ./packages/shared/prisma
COPY --from=builder /app/packages/shared/package*.json ./packages/shared/
COPY --from=builder /app/apps/web/.next ./apps/web/.next
COPY --from=builder /app/apps/web/package*.json ./apps/web/
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder /app/apps/worker/package*.json ./apps/worker/

# 安装生产依赖
RUN npm ci --only=production

# 生成 Prisma Client（生产环境）
RUN cd packages/shared && npx prisma generate

EXPOSE 3000

CMD ["npm", "start"]
