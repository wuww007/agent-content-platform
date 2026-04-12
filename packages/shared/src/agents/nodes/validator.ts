import { createAnthropicClient } from '../../core/anthropic-client.js';
import { validateChapterPrompt } from '../prompts/validator.js';
import { TutorialGenState, ValidationIssueData } from '../state.js';
import { lintTypeScript, lintPython } from '../../tools/code-linter.js';
import { logger } from '../../core/logger.js';
import { PrismaClient, GenerationStatus } from '@prisma/client';
function getModel() {
  return createAnthropicClient({ temperature: 0.2 });
}

const MAX_REVISION_ATTEMPTS = 3;

// 声明 prisma 变量类型
let prisma: PrismaClient | undefined;

export function setValidatorPrisma(client: PrismaClient) {
  prisma = client;
}

export function shouldContinueValidating(state: TutorialGenState): 'revise' | 'finish' {
  // 如果状态是 WRITING，说明需要修订
  if (state.status === GenerationStatus.WRITING) {
    return 'revise';
  }
  return 'finish';
}

export async function validatorNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  if (!prisma) {
    throw new Error('Prisma client not set. Call setValidatorPrisma() before running the graph.');
  }

  // 获取所有章节
  const chapters = await prisma.chapter.findMany({
    where: { generationId: state.generationId },
    orderBy: { order: 'asc' },
  });

  if (chapters.length === 0) {
    throw new Error('No chapters found for validation');
  }

  // 获取搜索结果用于验证上下文
  const searchResults = await prisma.searchResult.findMany({
    where: { generationId: state.generationId },
    select: { title: true, url: true, snippet: true },
  });

  let allPassed = true;
  let hasErrorsToRevise = false;
  const revisionAttempts = { ...state.revisionAttempts };

  for (const chapter of chapters) {
    if (!chapter.content) {
      logger.warn({ chapterId: chapter.id }, 'Skipping validation for empty chapter');
      continue;
    }

    logger.info(
      { chapter: chapter.title, generationId: state.generationId },
      'Starting validator node for chapter'
    );

    try {
      // 幂等性检查：如果章节已有验证结果，跳过 AI 验证但保留代码检查
      const existingIssues = ((chapter.validationIssues as unknown) as ValidationIssueData[]) || [];
      let issues: ValidationIssueData[] = [...existingIssues];
      let isPass = issues.length === 0;

      if (existingIssues.length === 0) {
        // 没有现有验证结果，执行 AI 验证
        const prompt = validateChapterPrompt(
          {
            order: chapter.order,
            title: chapter.title,
            content: chapter.content || '',
            codeBlocks: (chapter.codeBlocks as any) || [],
          },
          searchResults.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet }))
        );

        const response = await getModel().invoke(prompt);
        const content = response.content as string;

        try {
          // Try to extract JSON from markdown code block first
          const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
          const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
          const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            issues = parsed.issues || [];
            isPass = parsed.isPass ?? true;
          }
        } catch (e) {
          logger.warn({ err: e, content }, 'Failed to parse validation report');
        }
      } else {
        logger.info(
          { chapter: chapter.title, issueCount: existingIssues.length, generationId: state.generationId },
          'Using existing validation results for chapter'
        );
      }

      // 代码语法检查（始终执行，确保代码质量）
      const codeBlocks = (chapter.codeBlocks as any) || [];
      for (const codeBlock of codeBlocks) {
        const linter = codeBlock.language === 'typescript' ? lintTypeScript : lintPython;
        const lintResult = linter(codeBlock.code);

        if (!lintResult.isValid) {
          for (const error of lintResult.errors) {
            const issue: ValidationIssueData = {
              type: 'code_quality',
              severity: 'error',
              description: error,
              suggestion: 'Fix the syntax error in the code block',
            };
            issues.push(issue);
          }
          isPass = false;
        }
      }

      // 更新章节验证状态（只有在新验证或发现新代码问题时）
      if (existingIssues.length === 0 || issues.length !== existingIssues.length) {
        await prisma.chapter.update({
          where: { id: chapter.id },
          data: {
            validationIssues: issues as any,
          },
        });
      }

      if (!isPass) {
        allPassed = false;
        const currentAttempts = revisionAttempts[chapter.id] || 0;
        if (issues.some((i) => i.severity === 'error') && currentAttempts < MAX_REVISION_ATTEMPTS) {
          hasErrorsToRevise = true;
          revisionAttempts[chapter.id] = currentAttempts + 1;
        }
      }

      logger.info(
        {
          chapter: chapter.title,
          issueCount: issues.length,
          isPass,
          generationId: state.generationId,
        },
        'Validation completed for chapter'
      );
    } catch (error) {
      logger.error(
        { err: error, chapterId: chapter.id, generationId: state.generationId },
        'Validator node failed for chapter'
      );
      throw error;
    }
  }

  logger.info(
    { allPassed, hasErrorsToRevise, generationId: state.generationId },
    'All chapters validated'
  );

  // 如果有错误需要修订且未超过最大尝试次数，返回修订状态
  if (hasErrorsToRevise) {
    return {
      status: GenerationStatus.WRITING,
      revisionAttempts,
    };
  }

  return {
    status: GenerationStatus.PENDING_REVIEW,
    revisionAttempts,
  };
}
