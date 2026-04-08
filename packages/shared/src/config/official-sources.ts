import { SourceType, PrismaClient } from '@prisma/client';

// Prisma client instance for database queries
let prisma: PrismaClient | undefined;

export function setOfficialSourcesPrisma(client: PrismaClient) {
  prisma = client;
}

export interface SourcePattern {
  pattern: RegExp;
  name: string;
  type: 'official' | 'educational' | 'community';
  score: number;
}

export const OFFICIAL_SOURCE_PATTERNS: SourcePattern[] = [
  // 前端框架
  { pattern: /react\.dev/, name: 'React', type: 'official', score: 100 },
  { pattern: /vuejs\.org/, name: 'Vue', type: 'official', score: 100 },
  { pattern: /angular\.io/, name: 'Angular', type: 'official', score: 100 },
  { pattern: /svelte\.dev\/docs/, name: 'Svelte', type: 'official', score: 100 },
  { pattern: /nextjs\.org\/docs/, name: 'Next.js', type: 'official', score: 100 },
  { pattern: /nuxt\.com\/docs/, name: 'Nuxt', type: 'official', score: 100 },
  { pattern: /kit\.svelte\.dev\/docs/, name: 'SvelteKit', type: 'official', score: 100 },

  // 后端/运行时
  { pattern: /nodejs\.org\/docs/, name: 'Node.js', type: 'official', score: 100 },
  { pattern: /docs\.python\.org/, name: 'Python', type: 'official', score: 100 },
  { pattern: /golang\.org\/doc/, name: 'Go', type: 'official', score: 100 },
  { pattern: /docs\.rust-lang\.org/, name: 'Rust', type: 'official', score: 100 },
  { pattern: /www\.typescriptlang\.org\/docs/, name: 'TypeScript', type: 'official', score: 100 },
  { pattern: /deno\.land\/manual/, name: 'Deno', type: 'official', score: 100 },
  { pattern: /bun\.sh\/docs/, name: 'Bun', type: 'official', score: 100 },

  // 数据库
  { pattern: /www\.postgresql\.org\/docs/, name: 'PostgreSQL', type: 'official', score: 100 },
  { pattern: /docs\.mongodb\.com/, name: 'MongoDB', type: 'official', score: 100 },
  { pattern: /redis\.io\/docs/, name: 'Redis', type: 'official', score: 100 },
  { pattern: /dev\.mysql\.com\/doc/, name: 'MySQL', type: 'official', score: 100 },
  { pattern: /www\.sqlite\.org\/docs/, name: 'SQLite', type: 'official', score: 100 },
  { pattern: /prisma\.io\/docs/, name: 'Prisma', type: 'official', score: 100 },
  { pattern: /www\.sequelize\.org\/docs/, name: 'Sequelize', type: 'official', score: 100 },

  // 云服务
  { pattern: /docs\.aws\.amazon\.com/, name: 'AWS', type: 'official', score: 100 },
  { pattern: /learn\.microsoft\.com\/azure/, name: 'Azure', type: 'official', score: 100 },
  { pattern: /cloud\.google\.com\/docs/, name: 'GCP', type: 'official', score: 100 },
  { pattern: /vercel\.com\/docs/, name: 'Vercel', type: 'official', score: 100 },
  { pattern: /docs\.netlify\.com/, name: 'Netlify', type: 'official', score: 100 },
  { pattern: /docs\.docker\.com/, name: 'Docker', type: 'official', score: 100 },
  { pattern: /kubernetes\.io\/docs/, name: 'Kubernetes', type: 'official', score: 100 },

  // UI框架/库
  { pattern: /tailwindcss\.com\/docs/, name: 'Tailwind CSS', type: 'official', score: 100 },
  { pattern: /mui\.com\/material-ui/, name: 'Material-UI', type: 'official', score: 100 },
  { pattern: /ant\.design\/docs/, name: 'Ant Design', type: 'official', score: 100 },
  { pattern: /chakra-ui\.com\/docs/, name: 'Chakra UI', type: 'official', score: 100 },
  { pattern: /shadcn\.com\/docs/, name: 'shadcn/ui', type: 'official', score: 100 },

  // 构建工具
  { pattern: /vitejs\.dev\/guide/, name: 'Vite', type: 'official', score: 100 },
  { pattern: /webpack\.js\.org\/guides/, name: 'Webpack', type: 'official', score: 100 },
  { pattern: /rollupjs\.org\/guide/, name: 'Rollup', type: 'official', score: 100 },
  { pattern: /esbuild\.github\.io/, name: 'esbuild', type: 'official', score: 100 },

  // 权威教育平台
  { pattern: /developer\.mozilla\.org/, name: 'MDN Web Docs', type: 'educational', score: 95 },
  { pattern: /web\.dev/, name: 'Web.dev (Google)', type: 'educational', score: 95 },
  { pattern: /developer\.chrome\.com\/docs/, name: 'Chrome Developers', type: 'educational', score: 90 },
  { pattern: /www\.w3schools\.com/, name: 'W3Schools', type: 'educational', score: 75 },
  { pattern: /javascript\.info/, name: 'JavaScript.info', type: 'educational', score: 85 },

  // GitHub
  { pattern: /github\.com/, name: 'GitHub', type: 'community', score: 80 },

  // 通用官方文档匹配
  { pattern: /^https:\/\/(docs|documentation)\.[a-z0-9-]+\./, name: 'Generic Docs', type: 'official', score: 90 },
];

export interface CredibilityResult {
  sourceType: SourceType;
  domainScore: number;
  isOfficial: boolean;
  matchedSource: string | null;
}

export function assessSourceCredibility(url: string, title: string): CredibilityResult {
  // 尝试匹配已知模式
  for (const source of OFFICIAL_SOURCE_PATTERNS) {
    if (source.pattern.test(url)) {
      return {
        sourceType: mapTypeToEnum(source.type),
        domainScore: source.score,
        isOfficial: source.type === 'official',
        matchedSource: source.name,
      };
    }
  }

  // 启发式判断
  const urlLower = url.toLowerCase();
  const titleLower = title.toLowerCase();

  // 检查URL中是否包含官方文档特征
  const hasDocPattern = /\/(docs?|documentation|guide|api|reference)(\/|$)/.test(urlLower);
  const hasOfficialKeywords = /official|reference|guide|documentation/.test(titleLower);

  if (hasDocPattern && hasOfficialKeywords) {
    return {
      sourceType: SourceType.OFFICIAL,
      domainScore: 75,
      isOfficial: true,
      matchedSource: null,
    };
  }

  // 检查是否为Stack Overflow
  if (/stackoverflow\.com/.test(url)) {
    return {
      sourceType: SourceType.FORUM,
      domainScore: 70,
      isOfficial: false,
      matchedSource: 'Stack Overflow',
    };
  }

  // 检查是否为Dev.to, Medium等社区平台
  if (/dev\.to|medium\.com|hashnode\.dev/.test(url)) {
    return {
      sourceType: SourceType.COMMUNITY,
      domainScore: 50,
      isOfficial: false,
      matchedSource: null,
    };
  }

  // 默认：未知来源
  return {
    sourceType: SourceType.UNKNOWN,
    domainScore: 30,
    isOfficial: false,
    matchedSource: null,
  };
}

function mapTypeToEnum(type: 'official' | 'educational' | 'community'): SourceType {
  switch (type) {
    case 'official':
      return SourceType.OFFICIAL;
    case 'educational':
      return SourceType.EDUCATIONAL;
    case 'community':
      return SourceType.COMMUNITY;
    default:
      return SourceType.UNKNOWN;
  }
}

// 研究配置
export const RESEARCH_CONFIG = {
  maxQueries: 5,
  resultsPerQuery: 5,
  maxResultsToStore: 25,
  maxResultsForPlanner: 15,
  quota: {
    minOfficial: 3,
    minEducational: 2,
    maxPerDomain: 2,
  },
  maxPromptChars: 80000,
};

export interface ScoredSearchResult {
  title: string;
  url: string;
  snippet: string;
  sourceType: SourceType;
  domainScore: number;
  isOfficial: boolean;
  relevanceScore: number;
  compositeScore: number;
  matchedSource: string | null;
}

/**
 * 分层过滤搜索结果
 */
export function selectDiverseResults(
  results: ScoredSearchResult[],
  config: typeof RESEARCH_CONFIG.quota & { maxTotal: number } = { ...RESEARCH_CONFIG.quota, maxTotal: 15 }
): ScoredSearchResult[] {
  const selected: ScoredSearchResult[] = [];
  const domainCount = new Map<string, number>();

  // 按综合分数排序
  const sorted = [...results].sort((a, b) => b.compositeScore - a.compositeScore);

  // 第1轮：优先选官方来源
  for (const r of sorted) {
    if (selected.filter(s => s.sourceType === SourceType.OFFICIAL).length >= config.minOfficial) break;
    if (r.sourceType === SourceType.OFFICIAL && !selected.includes(r)) {
      const domain = new URL(r.url).hostname;
      const count = domainCount.get(domain) || 0;
      if (count < config.maxPerDomain) {
        selected.push(r);
        domainCount.set(domain, count + 1);
      }
    }
  }

  // 第2轮：补充教育来源
  for (const r of sorted) {
    if (selected.filter(s => s.sourceType === SourceType.EDUCATIONAL).length >= config.minEducational) break;
    if (selected.includes(r)) continue;
    if (r.sourceType === SourceType.EDUCATIONAL) {
      const domain = new URL(r.url).hostname;
      const count = domainCount.get(domain) || 0;
      if (count < config.maxPerDomain) {
        selected.push(r);
        domainCount.set(domain, count + 1);
      }
    }
  }

  // 第3轮：填充剩余配额，控制同域名数量
  for (const r of sorted) {
    if (selected.length >= config.maxTotal) break;
    if (selected.includes(r)) continue;

    const domain = new URL(r.url).hostname;
    const count = domainCount.get(domain) || 0;

    if (count < config.maxPerDomain) {
      selected.push(r);
      domainCount.set(domain, count + 1);
    }
  }

  return selected;
}

/**
 * 计算相关性分数
 */
export function calculateRelevance(
  results: Array<{ title: string; url: string; snippet: string }>,
  topic: string
): Array<{ title: string; url: string; snippet: string; relevanceScore: number }> {
  const topicWords = topic.toLowerCase().split(/\s+/).filter(w => w.length > 2);

  return results.map(r => {
    const text = (r.title + ' ' + r.snippet).toLowerCase();
    const matchCount = topicWords.filter(w => text.includes(w)).length;
    const relevanceScore = topicWords.length > 0 ? matchCount / topicWords.length : 0;

    return {
      ...r,
      relevanceScore,
    };
  });
}

/**
 * 获取用于Planner的搜索结果（已过滤）
 */
export async function getSearchResultsForPlanner(
  generationId: string,
  maxResults: number = RESEARCH_CONFIG.maxResultsForPlanner,
  prismaClient?: PrismaClient
): Promise<Array<{ title: string; url: string; snippet: string; isOfficial: boolean; sourceType: SourceType; domainScore: number }>> {
  const client = prismaClient ?? prisma;
  if (!client) {
    throw new Error('PrismaClient not available. Call setOfficialSourcesPrisma() first or pass prismaClient parameter.');
  }

  const results = await client.searchResult.findMany({
    where: { generationId },
    orderBy: [
      { isOfficial: 'desc' },
      { domainScore: 'desc' },
      { relevanceScore: 'desc' },
    ],
    take: maxResults,
    select: {
      title: true,
      url: true,
      snippet: true,
      isOfficial: true,
      sourceType: true,
      domainScore: true,
    },
  });

  return results;
}

/**
 * 评估并评分搜索结果
 */
export function scoreSearchResults(
  results: Array<{ title: string; url: string; snippet: string }>,
  topic: string
): ScoredSearchResult[] {
  // 先计算相关性
  const withRelevance = calculateRelevance(results, topic);

  // 再评估可信度
  return withRelevance.map(r => {
    const credibility = assessSourceCredibility(r.url, r.title);

    // 综合分数 = 相关性 × (可信度 / 100)
    const compositeScore = r.relevanceScore * (credibility.domainScore / 100);

    return {
      ...r,
      ...credibility,
      compositeScore,
    };
  });
}
