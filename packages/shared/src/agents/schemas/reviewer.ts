import { z } from 'zod';

export const outlineReviewSchema = z.object({
  isValid: z.boolean().describe('大纲是否通过验证'),
  issues: z
    .array(
      z.object({
        type: z.enum([
          'logic_gap',
          'order_issue',
          'content_missing',
          'content_redundancy',
          'difficulty_progression',
          'scope_issue',
        ]),
        severity: z.enum(['error', 'warning']),
        description: z.string().describe('问题描述'),
        suggestion: z.string().describe('改进建议'),
        affectedChapters: z.array(z.number()).optional().describe('受影响的章节序号'),
      })
    )
    .describe('发现的问题列表'),
  overallFeedback: z.string().describe('总体评价和改进建议'),
});

export type OutlineReviewResult = z.infer<typeof outlineReviewSchema>;
export type OutlineIssue = OutlineReviewResult['issues'][number];
