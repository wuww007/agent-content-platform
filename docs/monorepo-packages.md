# Monorepo 包共享配置技术文档

## 目录
1. [架构概览](#1-架构概览)
2. [配置方法](#2-配置方法)
3. [构建过程](#3-构建过程)
4. [达到的效果](#4-达到的效果)
5. [最佳实践](#5-最佳实践)

---

## 1. 架构概览

### 1.1 技术栈
- **Turborepo**: 任务编排和构建缓存
- **npm Workspaces**: 本地包依赖管理
- **TypeScript**: 类型检查和编译

### 1.2 目录结构
```
agent-content-platform/
├── apps/
│   ├── web/              # Next.js 前端应用
│   └── worker/           # 后台任务处理器
├── packages/
│   └── shared/           # 共享代码库
│       ├── src/
│       │   ├── core/     # 核心工具（日志、数据库、配置）
│       │   ├── agents/   # AI Agent 相关代码
│       │   ├── db/       # Prisma 数据库访问
│       │   └── tools/    # 工具函数
│       └── dist/         # 编译输出
├── package.json          # 根配置 + workspaces
└── turbo.json            # 构建管道配置
```

---

## 2. 配置方法

### 2.1 根目录配置

#### package.json - 启用 Workspaces
```json
{
  "name": "agent-content-platform",
  "private": true,
  "workspaces": [
    "apps/*",
    "packages/*"
  ],
  "devDependencies": {
    "turbo": "^2.0.0",
    "typescript": "^5.7.0"
  },
  "scripts": {
    "build": "turbo run build",
    "dev": "turbo run dev",
    "db:generate": "turbo run db:generate"
  }
}
```

**关键配置说明：**
| 配置项 | 作用 |
|--------|------|
| `workspaces` | 声明哪些目录是 workspace 包 |
| `private: true` | 防止误发布根包到 npm |

#### turbo.json - 任务管道
```json
{
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": ["**/.env.*local"],
  "tasks": {
    "build": {
      "dependsOn": ["^build", "^db:generate"],
      "outputs": [".next/**", "!.next/cache/**", "dist/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "db:generate": {
      "cache": false
    }
  }
}
```

**任务依赖语法：**
- `"build"` - 当前包的 build 任务
- `"^build"` - 依赖包的 build 任务（先执行）
- `"^db:generate"` - 依赖包的 db:generate 任务

---

### 2.2 Shared 包配置

#### packages/shared/package.json
```json
{
  "name": "@agent/shared",
  "version": "1.0.0",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": "./dist/index.js",
    "./agents": "./dist/agents/index.js",
    "./core": "./dist/core/index.js",
    "./db": "./dist/db/index.js",
    "./prompts": "./dist/prompts/index.js"
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch"
  }
}
```

**exports 字段详解：**
```
导入路径                  实际映射到
─────────────────────────────────────────────────
@agent/shared            → dist/index.js
@agent/shared/agents     → dist/agents/index.js
@agent/shared/core       → dist/core/index.js
@agent/shared/db         → dist/db/index.js
```

#### packages/shared/tsconfig.json
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": ["ES2022"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,        // 生成 .d.ts 类型声明
    "declarationMap": true,     // 生成类型映射文件
    "sourceMap": true           // 生成 source map
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

---

### 2.3 应用包配置

#### apps/worker/package.json
```json
{
  "name": "@agent/worker",
  "dependencies": {
    "@agent/shared": "*"    // workspace 协议，指向本地包
  }
}
```

#### apps/web/package.json
```json
{
  "name": "@agent/web",
  "dependencies": {
    "@agent/shared": "*"
  }
}
```

**workspace 协议说明：**
- `"@agent/shared": "*"` - 使用 workspaces 中的本地版本
- 不需要指定版本号，自动链接到 packages/shared
- 运行 `npm install` 时自动创建软链接

---

## 3. 构建过程

### 3.1 构建顺序图

```
                    ┌─────────────────┐
                    │  npm install    │
                    │  (创建软链接)    │
                    └────────┬────────┘
                             │
                             ▼
┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
│ @agent/shared    │  │   @agent/worker  │  │    @agent/web    │
│                  │  │                  │  │                  │
│ 1. 执行 build    │  │ 1. 等待依赖构建   │  │ 1. 等待依赖构建   │
│ 2. tsc 编译      │  │ 2. 编译 src/     │  │ 2. next build    │
│ 3. 输出到 dist/  │  │ 3. 输出到 dist/  │  │ 3. 输出到 .next/ │
└──────────────────┘  └──────────────────┘  └──────────────────┘
        │                      │                      │
        └──────────────────────┼──────────────────────┘
                               │
                               ▼
                    ┌──────────────────┐
                    │   所有包构建完成   │
                    └──────────────────┘
```

### 3.2 详细构建流程

#### 步骤 1: 依赖安装阶段
```bash
npm install
```

执行内容：
1. 解析所有 workspace 的 package.json
2. 在 `node_modules/` 创建软链接：
   ```
   node_modules/@agent/shared → packages/shared
   ```
3. 安装共享依赖到根目录 node_modules

#### 步骤 2: 开发模式
```bash
npm run dev
# 等价于: turbo run dev
```

执行内容：
1. 并行启动所有包的 dev 脚本
2. `@agent/shared`: `tsc --watch`（监听源码变化自动编译）
3. `@agent/worker`: `tsx watch src/worker.ts`（热重载）
4. `@agent/web`: `next dev`（Next.js 开发服务器）

#### 步骤 3: 生产构建
```bash
npm run build
# 等价于: turbo run build
```

执行顺序（根据 `dependsOn`）：
1. **阶段 1**: `@agent/shared` 构建
   - 执行 `tsc`
   - 编译 `src/` → `dist/`
   - 生成类型声明文件

2. **阶段 2**: `@agent/worker` 和 `@agent/web` 并行构建
   - 读取 `@agent/shared/dist/` 的内容
   - 完成各自构建

### 3.3 增量构建与缓存

Turborepo 会自动缓存构建结果：
```
┌─────────────────────────────────────────────────────────┐
│  构建缓存键计算（基于）：                                  │
│  1. 包的源码文件内容 (src/**)                             │
│  2. package.json 依赖声明                                 │
│  3. turbo.json 任务配置                                   │
│  4. 环境变量（如 .env.local）                             │
└─────────────────────────────────────────────────────────┘
```

---

## 4. 达到的效果

### 4.1 代码复用

**Before (重复代码):**
```
apps/web/src/lib/database.ts      # 复制粘贴
apps/worker/src/lib/database.ts   # 复制粘贴
```

**After (统一引用):**
```
packages/shared/src/core/database.ts  # 一份代码
apps/web → import from '@agent/shared/db'
apps/worker → import from '@agent/shared/db'
```

### 4.2 类型安全

**导入示例：**
```typescript
// 主入口导入
import { logger, config } from '@agent/shared';

// 子路径导入（按需加载）
import { prisma } from '@agent/shared/db';
import { createAgentGraph } from '@agent/shared/agents';
import { anthropicClient } from '@agent/shared/core';

// 自动获得类型提示和类型检查
logger.info('启动服务');  // 类型安全的方法调用
```

### 4.3 开发体验

| 特性 | 效果 |
|------|------|
| **类型提示** | 编辑器自动补全 shared 包的导出内容 |
| **热重载** | 修改 shared 源码，依赖方自动感知变化 |
| **单一版本** | 所有应用使用同一版本的 shared 代码 |
| **独立部署** | 各应用可独立构建和部署 |

### 4.4 构建产物结构

```
packages/shared/dist/
├── index.js              # 主入口
├── index.d.ts            # 类型声明
├── agents/
│   ├── index.js
│   ├── index.d.ts
│   ├── graph.js
│   └── ...
├── core/
│   ├── index.js
│   ├── database.js
│   └── ...
└── db/
    ├── index.js
    └── ...
```

---

## 5. 最佳实践

### 5.1 添加新的子路径导出

1. 在 `packages/shared/src/` 创建新目录和入口文件
2. 在 `packages/shared/package.json` 添加 exports:
   ```json
   "exports": {
     "./new-module": "./dist/new-module/index.js"
   }
   ```
3. 重新构建: `npm run build`

### 5.2 添加新的 workspace 包

1. 创建目录结构: `packages/new-package/`
2. 创建 `package.json`:
   ```json
   {
     "name": "@agent/new-package",
     "version": "1.0.0",
     "main": "./dist/index.js"
   }
   ```
3. 在依赖方添加 `"@agent/new-package": "*"`
4. 运行 `npm install`

### 5.3 依赖管理原则

- **shared 包**：放置所有共享依赖（如 @anthropic-ai/sdk, prisma）
- **应用包**：只放应用特有的依赖
- **避免循环依赖**: shared 包不应依赖 apps 下的任何包

### 5.4 常见命令速查

```bash
# 安装所有依赖
npm install

# 开发模式（所有包）
npm run dev

# 构建所有包
npm run build

# 仅构建 shared 包
cd packages/shared && npm run build

# 查看构建缓存
npx turbo run build --dry
```

---

## 附录：文件清单

| 文件路径 | 作用 |
|----------|------|
| `package.json` | 根配置，声明 workspaces |
| `turbo.json` | 构建管道和任务依赖 |
| `packages/shared/package.json` | shared 包元数据和 exports |
| `packages/shared/tsconfig.json` | TypeScript 编译配置 |
| `apps/*/package.json` | 应用依赖声明 |
