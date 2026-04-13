import { logger } from '../../core/logger.js';
import { SourceType } from '@prisma/client';

export interface Context7DocResult {
  title: string;
  url: string;
  snippet: string;
  isOfficial: boolean;
  sourceType: SourceType;
  domainScore: number;
  relevanceScore: number;
  fromContext7: boolean;
}

interface LibraryMapping {
  libraryId?: string;
  docUrl: string;
  description: string;
  aliases?: string[];
}

/**
 * 常见技术库到 Context7 library ID / 官方文档的映射表
 * 未来可通过 Context7 API 动态扩展
 */
const TECH_LIBRARY_MAP: Record<string, LibraryMapping> = {
  react: {
    libraryId: '/facebook/react',
    docUrl: 'https://react.dev',
    description: 'React 官方文档',
    aliases: ['reactjs', 'react.js'],
  },
  'next.js': {
    libraryId: '/vercel/next.js',
    docUrl: 'https://nextjs.org/docs',
    description: 'Next.js 官方文档',
    aliases: ['nextjs', 'next js'],
  },
  vue: {
    libraryId: '/vuejs/vue',
    docUrl: 'https://vuejs.org',
    description: 'Vue 官方文档',
    aliases: ['vuejs', 'vue.js'],
  },
  angular: {
    libraryId: '/angular/angular',
    docUrl: 'https://angular.io/docs',
    description: 'Angular 官方文档',
  },
  svelte: {
    libraryId: '/sveltejs/svelte',
    docUrl: 'https://svelte.dev/docs',
    description: 'Svelte 官方文档',
  },
  typescript: {
    libraryId: '/microsoft/typescript',
    docUrl: 'https://www.typescriptlang.org/docs',
    description: 'TypeScript 官方文档',
    aliases: ['ts'],
  },
  'node.js': {
    libraryId: '/nodejs/node',
    docUrl: 'https://nodejs.org/docs',
    description: 'Node.js 官方文档',
    aliases: ['nodejs', 'node js'],
  },
  prisma: {
    libraryId: '/prisma/prisma',
    docUrl: 'https://www.prisma.io/docs',
    description: 'Prisma 官方文档',
  },
  langgraph: {
    libraryId: '/langchain-ai/langgraph',
    docUrl: 'https://langchain-ai.github.io/langgraph/',
    description: 'LangGraph 官方文档',
    aliases: ['lang graph'],
  },
  langchain: {
    libraryId: '/langchain-ai/langchain',
    docUrl: 'https://python.langchain.com/docs/',
    description: 'LangChain 官方文档',
  },
  'tailwind css': {
    libraryId: '/tailwindlabs/tailwindcss',
    docUrl: 'https://tailwindcss.com/docs',
    description: 'Tailwind CSS 官方文档',
    aliases: ['tailwindcss'],
  },
  docker: {
    libraryId: '/docker/docs',
    docUrl: 'https://docs.docker.com',
    description: 'Docker 官方文档',
  },
  kubernetes: {
    libraryId: '/kubernetes/kubernetes',
    docUrl: 'https://kubernetes.io/docs',
    description: 'Kubernetes 官方文档',
    aliases: ['k8s'],
  },
  postgresql: {
    libraryId: '/postgresql/postgresql',
    docUrl: 'https://www.postgresql.org/docs',
    description: 'PostgreSQL 官方文档',
    aliases: ['postgres', 'psql'],
  },
  mongodb: {
    libraryId: '/mongodb/mongodb',
    docUrl: 'https://docs.mongodb.com',
    description: 'MongoDB 官方文档',
    aliases: ['mongo'],
  },
  redis: {
    libraryId: '/redis/redis',
    docUrl: 'https://redis.io/docs',
    description: 'Redis 官方文档',
  },
  python: {
    libraryId: '/python/python',
    docUrl: 'https://docs.python.org/3',
    description: 'Python 官方文档',
  },
  go: {
    libraryId: '/golang/go',
    docUrl: 'https://golang.org/doc',
    description: 'Go 官方文档',
    aliases: ['golang'],
  },
  rust: {
    libraryId: '/rust-lang/rust',
    docUrl: 'https://doc.rust-lang.org',
    description: 'Rust 官方文档',
  },
  vite: {
    libraryId: '/vitejs/vite',
    docUrl: 'https://vitejs.dev/guide',
    description: 'Vite 官方文档',
  },
  webpack: {
    libraryId: '/webpack/webpack',
    docUrl: 'https://webpack.js.org/guides',
    description: 'Webpack 官方文档',
  },
  aws: {
    libraryId: '/aws/aws',
    docUrl: 'https://docs.aws.amazon.com',
    description: 'AWS 官方文档',
    aliases: ['amazon web services'],
  },
  vercel: {
    libraryId: '/vercel/vercel',
    docUrl: 'https://vercel.com/docs',
    description: 'Vercel 官方文档',
  },
  mui: {
    libraryId: '/mui/material-ui',
    docUrl: 'https://mui.com/material-ui',
    description: 'Material-UI 官方文档',
    aliases: ['material-ui', 'material ui'],
  },
  'shadcn/ui': {
    libraryId: '/shadcn/ui',
    docUrl: 'https://ui.shadcn.com/docs',
    description: 'shadcn/ui 官方文档',
    aliases: ['shadcn'],
  },
  git: {
    libraryId: '/git/git',
    docUrl: 'https://git-scm.com/doc',
    description: 'Git 官方文档',
  },
  github: {
    libraryId: '/github/github',
    docUrl: 'https://docs.github.com',
    description: 'GitHub 官方文档',
  },
  npm: {
    libraryId: '/npm/npm',
    docUrl: 'https://docs.npmjs.com',
    description: 'npm 官方文档',
  },
  deno: {
    libraryId: '/denoland/deno',
    docUrl: 'https://deno.land/manual',
    description: 'Deno 官方文档',
  },
  bun: {
    libraryId: '/oven-sh/bun',
    docUrl: 'https://bun.sh/docs',
    description: 'Bun 官方文档',
  },
  graphql: {
    libraryId: '/graphql/graphql',
    docUrl: 'https://graphql.org/learn',
    description: 'GraphQL 官方文档',
  },
  trpc: {
    libraryId: '/trpc/trpc',
    docUrl: 'https://trpc.io/docs',
    description: 'tRPC 官方文档',
  },
  zod: {
    libraryId: '/colinhacks/zod',
    docUrl: 'https://zod.dev',
    description: 'Zod 官方文档',
  },
  jest: {
    libraryId: '/jestjs/jest',
    docUrl: 'https://jestjs.io/docs',
    description: 'Jest 官方文档',
  },
  vitest: {
    libraryId: '/vitest-dev/vitest',
    docUrl: 'https://vitest.dev/guide',
    description: 'Vitest 官方文档',
  },
  playwright: {
    libraryId: '/microsoft/playwright',
    docUrl: 'https://playwright.dev/docs',
    description: 'Playwright 官方文档',
  },
  bullmq: {
    libraryId: '/taskforcesh/bullmq',
    docUrl: 'https://docs.bullmq.io',
    description: 'BullMQ 官方文档',
  },
};

/**
 * 从 section 内容中提取可能的技术库名称
 */
function extractTechKeywords(title: string, keyPoints: string[]): string[] {
  const text = (title + ' ' + keyPoints.join(' ')).toLowerCase();
  const keywords = new Set<string>();

  for (const [tech, info] of Object.entries(TECH_LIBRARY_MAP)) {
    const terms = [tech, ...(info.aliases || [])];
    for (const term of terms) {
      // 使用单词边界匹配，避免 "go" 匹配 "going"
      const pattern = new RegExp(`\\b${term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      if (pattern.test(text)) {
        keywords.add(tech);
        break;
      }
    }
  }

  return Array.from(keywords);
}

/**
 * 通过 Context7 API 查询官方文档
 */
async function queryContext7Api(
  apiUrl: string,
  techs: string[],
  sectionTitle: string,
  sectionKeyPoints: string[]
): Promise<Context7DocResult[]> {
  const results: Context7DocResult[] = [];
  const query = `${sectionTitle} ${sectionKeyPoints.join(' ')}`;

  for (const tech of techs) {
    const info = TECH_LIBRARY_MAP[tech];
    if (!info?.libraryId) continue;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`${apiUrl}/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          libraryId: info.libraryId,
          query,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        logger.warn(
          { tech, status: response.status },
          'Context7 API query failed for tech'
        );
        continue;
      }

      const data = (await response.json()) as {
        results?: Array<{ title: string; url: string; content: string }>;
      };

      if (data.results && data.results.length > 0) {
        results.push(
          ...data.results.slice(0, 2).map((r) => ({
            title: r.title,
            url: r.url,
            snippet: r.content.slice(0, 300),
            isOfficial: true,
            sourceType: SourceType.OFFICIAL,
            domainScore: 100,
            relevanceScore: 0.95,
            fromContext7: true,
          }))
        );
      }
    } catch (err) {
      logger.warn({ err, tech }, 'Context7 API call failed for tech');
    }
  }

  return results;
}

/**
 * 回退到静态官方文档链接
 */
function getStaticDocResults(techs: string[]): Context7DocResult[] {
  return techs
    .filter((tech) => TECH_LIBRARY_MAP[tech])
    .map((tech) => {
    const info = TECH_LIBRARY_MAP[tech];
    return {
      title: info.description,
      url: info.docUrl,
      snippet: `本节内容涉及 ${tech}，建议参考官方文档以获取最准确、最新的技术信息。官方文档地址：${info.docUrl}`,
      isOfficial: true,
      sourceType: SourceType.OFFICIAL,
      domainScore: 100,
      relevanceScore: 1.0,
      fromContext7: true,
    };
  });
}

/**
 * 查询 Context7 / 官方文档参考。
 *
 * 当当前 section 涉及已知技术库时，此函数会：
 * 1. 若环境配置了 CONTEXT7_API_URL，尝试通过 HTTP 调用 Context7 API 获取动态文档摘要
 * 2. 否则回退到内置的官方文档链接映射表
 *
 * 返回的结果格式与 SearchResult 兼容，可直接用于 writer prompt。
 */
export async function queryContext7Docs(
  sectionTitle: string,
  sectionKeyPoints: string[]
): Promise<Context7DocResult[]> {
  const techs = extractTechKeywords(sectionTitle, sectionKeyPoints);

  if (techs.length === 0) {
    return [];
  }

  logger.info(
    { sectionTitle, matchedTechs: techs },
    'Detected potential tech libraries for Context7 lookup'
  );

  const context7ApiUrl = process.env.CONTEXT7_API_URL;

  if (context7ApiUrl) {
    const apiResults = await queryContext7Api(
      context7ApiUrl,
      techs,
      sectionTitle,
      sectionKeyPoints
    );

    if (apiResults.length > 0) {
      logger.info(
        { sectionTitle, resultCount: apiResults.length },
        'Context7 API returned docs'
      );
      return apiResults;
    }

    logger.info(
      { sectionTitle },
      'Context7 API returned no results, falling back to static docs'
    );
  }

  return getStaticDocResults(techs);
}
