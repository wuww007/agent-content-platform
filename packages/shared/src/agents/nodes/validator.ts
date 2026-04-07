import { createAnthropicClient } from '../../core/anthropic-client.js';
import { validateChapterPrompt } from '../prompts/validator.js';
import { TutorialGenState, ValidationReport, ValidationIssue } from '../state.js';
import { lintTypeScript, lintPython } from '../../tools/code-linter.js';
import { logger } from '../../core/logger.js';

const model = createAnthropicClient({ temperature: 0.2 });

const MAX_REVISION_ATTEMPTS = 3;

export function shouldContinueValidating(state: TutorialGenState): 'revise' | 'finish' {
  const currentChapter = state.chapters[state.currentChapterIndex - 1];
  const currentReport = state.validationReports.find(
    (r) => r.chapterOrder === currentChapter?.order
  );

  if (!currentReport) {
    return 'finish';
  }

  const hasErrors = currentReport.issues.some((i) => i.severity === 'error');
  const revisionCount = state.revisionAttempts[currentChapter.order] || 0;

  if (hasErrors && revisionCount < MAX_REVISION_ATTEMPTS) {
    return 'revise';
  }

  return 'finish';
}

export async function validatorNode(state: TutorialGenState): Promise<Partial<TutorialGenState>> {
  const currentChapter = state.chapters[state.currentChapterIndex - 1];
  logger.info({ chapter: currentChapter?.title }, 'Starting validator node');

  if (!currentChapter) {
    throw new Error('No chapter found to validate');
  }

  try {
    const prompt = validateChapterPrompt(currentChapter, state.searchResults);
    const response = await model.invoke(prompt);
    const content = response.content as string;

    let report: ValidationReport = {
      chapterOrder: currentChapter.order,
      issues: [],
      isPass: true,
    };

    try {
      // Try to extract JSON from markdown code block first
      const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonContent = codeBlockMatch ? codeBlockMatch[1].trim() : content;
      const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        report = {
          chapterOrder: currentChapter.order,
          issues: parsed.issues || [],
          isPass: parsed.isPass ?? true,
        };
      }
    } catch (e) {
      logger.warn({ err: e, content }, 'Failed to parse validation report');
    }

    for (const codeBlock of currentChapter.codeBlocks) {
      const linter = codeBlock.language === 'typescript' ? lintTypeScript : lintPython;
      const lintResult = linter(codeBlock.code);

      if (!lintResult.isValid) {
        for (const error of lintResult.errors) {
          const issue: ValidationIssue = {
            type: 'code_quality',
            severity: 'error',
            description: error,
            suggestion: 'Fix the syntax error in the code block',
          };
          report.issues.push(issue);
        }
        report.isPass = false;
      }
    }

    const updatedReports = [...state.validationReports, report];

    // Calculate updated revision attempts
    const chapterOrder = currentChapter.order;
    const currentAttempts = state.revisionAttempts[chapterOrder] || 0;
    const hasErrors = report.issues.some((i) => i.severity === 'error');
    const updatedRevisionAttempts = hasErrors
      ? { ...state.revisionAttempts, [chapterOrder]: currentAttempts + 1 }
      : state.revisionAttempts;

    logger.info(
      { chapter: currentChapter.title, issueCount: report.issues.length, isPass: report.isPass },
      'Validation completed'
    );

    return {
      validationReports: updatedReports,
      revisionAttempts: updatedRevisionAttempts,
    };
  } catch (error) {
    logger.error({ err: error, chapterIndex: state.currentChapterIndex }, 'Validator node failed');
    throw error;
  }
}
