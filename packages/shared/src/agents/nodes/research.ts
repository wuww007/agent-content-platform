import { createGLMSearchQueryLLM } from '../../core/llm-tools.js';
import { webSearch, SearchQuery } from '@agent/shared/tools';
import { generateSearchQueriesPrompt } from '../prompts/research.js';
import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';
import { GenerationStatus, SourceType, ReviewStage } from '@prisma/client';
import {
  scoreSearchResults,
  selectDiverseResults,
  RESEARCH_CONFIG,
} from '@agent/shared/config';
import { getPrismaContext, hasPrismaContext } from '../../core/prisma-context.js';
import { extractTextFromContent } from '../utils.js';
import { getCacheHit, saveToSharedCache } from '../tools/material-cache.js';
import { extractTagsFromContent } from '../tools/tag-extractor.js';

export async function researchNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ topic: state.topic, generationId: state.generationId }, 'Starting research node');

  if (!hasPrismaContext()) {
    throw new Error('Prisma client not set. Call setPrismaContext() before running the graph.');
  }

  try {
    // 幂等性检查：如果已有审核通过的research结果，直接返回
    const generation = await getPrismaContext().tutorialGeneration.findUnique({
      where: { id: state.generationId },
      select: { researchApproved: true },
    });

    if (generation?.researchApproved) {
      logger.info({ generationId: state.generationId }, 'Research already approved, skipping');
      return {
        status: GenerationStatus.PLANNING,
      };
    }

    // 检查是否已有搜索结果（可能是重新生成）
    const existingResults = await getPrismaContext().searchResult.count({
      where: { generationId: state.generationId },
    });

    if (existingResults > 0 && !state.reviewFeedback) {
      logger.info(
        { resultCount: existingResults, generationId: state.generationId },
        'Search results already exist, skipping research'
      );
      return {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.RESEARCH_REVIEW,
      };
    }

    // 如果有审核反馈，根据反馈调整搜索策略
    let searchQueries: SearchQuery[] = [];
    if (state.reviewFeedback) {
      logger.info({ feedback: state.reviewFeedback }, 'Adjusting search based on review feedback');
      // 解析反馈中的关键词，生成更精准的查询
      searchQueries = generateAdjustedQueries(state.topic, state.reviewFeedback);
    } else if (state.selectedScheme?.searchKeywords && state.selectedScheme.searchKeywords.length > 0) {
      // 使用选定方案的搜索关键词
      logger.info(
        { keywords: state.selectedScheme.searchKeywords },
        'Using selected scheme keywords for search'
      );
      searchQueries = state.selectedScheme.searchKeywords.map((keyword) => ({
        query: keyword,
        category: 'general' as const,
      }));
    } else {
      // 生成搜索查询
      const prompt = generateSearchQueriesPrompt(state.topic, state.targetAudience || '');
      const response = await createGLMSearchQueryLLM().invoke(prompt);
      const content = extractTextFromContent(response.content);

      let queries: string[] = [];
      try {
        // Try to extract JSON from markdown code block first
        const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
        const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
        const jsonMatch = jsonContent.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
          throw new Error('No JSON array found in response');
        }
        queries = JSON.parse(jsonMatch[0]);
      } catch (e) {
        logger.warn({ err: e, content }, 'Failed to parse search queries, using fallback');
        queries = [
          `${state.topic} tutorial guide`,
          `${state.topic} best practices`,
          `${state.topic} examples`,
        ];
      }

      searchQueries = queries.map((q) => ({ query: q, category: 'general' }));
    }

    // ========== 共享素材库缓存查询 ==========
    const cachedUrls = new Set<string>();
    const cachedResults: Array<{ title: string; url: string; snippet: string }> = [];
    const cacheHitUpdates: Array<{ id: string }> = [];

    // 并行查缓存（lookupCacheByTags 内部用 query 提取 tags）
    const cacheHits = await Promise.all(
      searchQueries.map((sq) => getCacheHit(sq.query))
    );

    for (const cacheHit of cacheHits) {
      if (cacheHit && !cachedUrls.has(cacheHit.material.url)) {
        cachedResults.push({
          title: cacheHit.material.title,
          url: cacheHit.material.url,
          snippet: cacheHit.material.snippet,
        });
        cachedUrls.add(cacheHit.material.url);
        cacheHitUpdates.push({ id: cacheHit.material.id });
      }
    }

    // 批量更新 lastUsedAt / useCount（一次 DB roundtrip）
    if (cacheHitUpdates.length > 0) {
      await getPrismaContext().$transaction(
        cacheHitUpdates.map(({ id }) =>
          getPrismaContext().sharedMaterial.update({
            where: { id },
            data: { lastUsedAt: new Date(), useCount: { increment: 1 } },
          })
        )
      );
    }

    // webSearch 调用所有查询，由 URL 去重保证不重复存储
    const freshResults = searchQueries.length > 0
      ? await webSearch(searchQueries)
      : [];

    // 合并结果（按 URL 去重）
    const allResults = [
      ...cachedResults,
      ...freshResults.filter((r) => !cachedUrls.has(r.url)),
    ];
    // ========== 缓存查询结束 ==========

    // 对结果进行可信度评分和相关性计算
    const scoredResults = scoreSearchResults(
      allResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet })),
      state.topic
    );

    // 搜索结果写入共享缓存（评分之后）—— 每条结果从内容提取 tags
    if (freshResults.length > 0) {
      const freshUrls = new Set(freshResults.map((r) => r.url));
      const scoredForCache = scoredResults.filter((r) => freshUrls.has(r.url));
      // 并行对每条结果提取 tags（基于 title + snippet）
      const perResultTags = await Promise.all(
        scoredForCache.map((r) => extractTagsFromContent(r.title, r.snippet))
      );
      await saveToSharedCache(
        searchQueries[0]?.query ?? state.topic,
        scoredForCache.map((r, i) => ({
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          sourceType: r.sourceType,
          domainScore: r.domainScore,
          isOfficial: r.isOfficial,
          tags: perResultTags[i],
        }))
      );
    }

    // 分层过滤，选择最优质的结果
    const selectedResults = selectDiverseResults(scoredResults, {
      ...RESEARCH_CONFIG.quota,
      maxTotal: RESEARCH_CONFIG.maxResultsToStore,
    });

    logger.info(
      {
        totalResults: allResults.length,
        fromCache: cachedResults.length,
        fresh: freshResults.length,
        selectedResults: selectedResults.length,
        officialCount: selectedResults.filter((r) => r.isOfficial).length,
        educationalCount: selectedResults.filter((r) => r.sourceType === SourceType.EDUCATIONAL).length,
        generationId: state.generationId,
      },
      'Research completed with credibility scoring'
    );

    // 保存搜索结果到数据库（使用事务）
    await getPrismaContext().$transaction([
      // 如果是重新生成，先删除旧结果
      getPrismaContext().searchResult.deleteMany({
        where: { generationId: state.generationId },
      }),
      // 插入新结果
      ...selectedResults.map((result) =>
        getPrismaContext().searchResult.create({
          data: {
            generationId: state.generationId,
            title: result.title,
            url: result.url,
            snippet: result.snippet,
            sourceType: result.sourceType,
            domainScore: result.domainScore,
            isOfficial: result.isOfficial,
            relevanceScore: result.relevanceScore,
          },
        })
      ),
    ]);

    // 创建人工审核记录
    const review = await getPrismaContext().generationReview.create({
      data: {
        generationId: state.generationId,
        stage: ReviewStage.RESEARCH_REVIEW,
        reviewData: {
          searchResults: selectedResults.map((r) => ({
            title: r.title,
            url: r.url,
            snippet: r.snippet,
            isOfficial: r.isOfficial,
            domainScore: r.domainScore,
            sourceType: r.sourceType,
            matchedSource: r.matchedSource,
          })),
          totalFound: allResults.length,
          selectedCount: selectedResults.length,
          officialCount: selectedResults.filter((r) => r.isOfficial).length,
        },
      },
    });

    // 更新任务状态为待审核
    await getPrismaContext().tutorialGeneration.update({
      where: { id: state.generationId },
      data: {
        status: GenerationStatus.PENDING_REVIEW,
        currentReviewStage: ReviewStage.RESEARCH_REVIEW,
        currentReviewId: review.id,
      },
    });

    logger.info(
      { resultCount: selectedResults.length, generationId: state.generationId, reviewId: review.id },
      'Research completed and pending human review'
    );

    return {
      status: GenerationStatus.PENDING_REVIEW,
      currentReviewStage: ReviewStage.RESEARCH_REVIEW,
      pendingReviewId: review.id,
    };
  } catch (error) {
    logger.error({ err: error, generationId: state.generationId }, 'Research node failed');
    throw error;
  }
}

/**
 * 根据审核反馈生成调整后的搜索查询
 */
function generateAdjustedQueries(topic: string, feedback: string): SearchQuery[] {
  // 简单的关键词提取逻辑
  const feedbackLower = feedback.toLowerCase();

  const queries: SearchQuery[] = [
    // 基础查询
    { query: `${topic} official documentation`, category: 'official' },
    { query: `${topic} best practices 2024`, category: 'general' },
  ];

  // 如果反馈提到需要更多官方来源
  if (feedbackLower.includes('official') || feedbackLower.includes('权威') || feedbackLower.includes('官方')) {
    queries.unshift(
      { query: `${topic} site:docs.* OR inurl:docs`, category: 'official' },
      { query: `${topic} site:*.dev OR site:*.org`, category: 'official' }
    );
  }

  // 如果反馈提到需要更多示例
  if (feedbackLower.includes('example') || feedbackLower.includes('示例') || feedbackLower.includes('例子')) {
    queries.push(
      { query: `${topic} examples tutorial`, category: 'general' },
      { query: `${topic} code examples github`, category: 'community' }
    );
  }

  // 如果反馈提到需要更多深度内容
  if (feedbackLower.includes('depth') || feedbackLower.includes('深度') || feedbackLower.includes('详细')) {
    queries.push(
      { query: `${topic} advanced guide`, category: 'general' },
      { query: `${topic} comprehensive tutorial`, category: 'general' }
    );
  }

  return queries.slice(0, 5);
}

/**
 * 获取用于Planner的搜索结果（已过滤）
 */
export async function getSearchResultsForPlanner(
  generationId: string,
  maxResults: number = RESEARCH_CONFIG.maxResultsForPlanner
): Promise<Array<{ title: string; url: string; snippet: string; isOfficial: boolean; sourceType: SourceType; domainScore: number }>> {
  if (!hasPrismaContext()) {
    throw new Error('Prisma client not set');
  }

  const results = await getPrismaContext().searchResult.findMany({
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
