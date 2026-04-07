import { createAnthropicClient } from '../../core/anthropic-client.js';
import { webSearch, SearchQuery } from '../../tools/web-search.js';
import { generateSearchQueriesPrompt } from '../prompts/research.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, GenerationStatus } from '@prisma/client';

const model = createAnthropicClient({ temperature: 0.2 });

// 声明 prisma 变量类型
let prisma: PrismaClient | undefined;

export function setResearchPrisma(client: PrismaClient) {
  prisma = client;
}

export async function researchNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ topic: state.topic, generationId: state.generationId }, 'Starting research node');

  if (!prisma) {
    throw new Error('Prisma client not set. Call setResearchPrisma() before running the graph.');
  }

  try {
    // 幂等性检查：如果已有搜索结果，直接返回
    const existingResults = await prisma.searchResult.count({
      where: { generationId: state.generationId },
    });

    if (existingResults > 0) {
      logger.info(
        { resultCount: existingResults, generationId: state.generationId },
        'Search results already exist, skipping research'
      );
      return {
        status: GenerationStatus.PLANNING,
      };
    }

    // 生成搜索查询
    const prompt = generateSearchQueriesPrompt(state.topic, state.targetAudience);
    const response = await model.invoke(prompt);
    const content = response.content as string;

    let queries: string[] = [];
    try {
      // Try to extract JSON from markdown code block first
      const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
      const jsonMatch = jsonContent.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        queries = JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      logger.warn({ err: e, content }, 'Failed to parse search queries, using fallback');
      queries = [
        `${state.topic} tutorial guide`,
        `${state.topic} best practices`,
        `${state.topic} examples`,
      ];
    }

    const searchQueries: SearchQuery[] = queries.map((q) => ({ query: q, category: 'general' }));
    const searchResults = await webSearch(searchQueries);

    // 保存搜索结果到数据库
    await prisma.$transaction(
      searchResults.map((result) =>
        prisma!.searchResult.create({
          data: {
            generationId: state.generationId,
            title: result.title,
            url: result.url,
            snippet: result.snippet,
          },
        })
      )
    );

    logger.info({ resultCount: searchResults.length, generationId: state.generationId }, 'Research completed and saved to database');

    return {
      status: GenerationStatus.PLANNING,
    };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Research node failed');
    throw error;
  }
}
