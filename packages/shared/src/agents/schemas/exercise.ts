import { z } from 'zod';

export const quizOptionSchema = z.object({
  label: z.string().min(1).describe('选项文本'),
  value: z.string().min(1).describe('选项标识（如 A, B, C）'),
});

export const quizExerciseSchema = z.object({
  type: z.literal('quiz'),
  quizType: z.enum(['single_choice', 'multiple_choice']).describe('单选或多选'),
  question: z.string().min(10).describe('题目'),
  options: z.array(quizOptionSchema).min(2).max(6).describe('选项列表'),
  correctAnswer: z.string().min(1).describe('正确答案：单选为 option.value，多选为逗号分隔'),
  explanation: z.string().min(10).describe('答案解析'),
  difficulty: z.enum(['easy', 'medium', 'hard']).describe('难度'),
});

export const shortAnswerExerciseSchema = z.object({
  type: z.literal('short_answer'),
  question: z.string().min(10).describe('题目'),
  sampleAnswer: z.string().min(10).describe('参考答案要点'),
  keyPoints: z.array(z.string().min(1)).min(1).describe('评分关键词列表'),
  difficulty: z.enum(['easy', 'medium', 'hard']).describe('难度'),
});

export const testCaseSchema = z.object({
  input: z.string().describe('输入'),
  expectedOutput: z.string().describe('期望输出'),
  description: z.string().optional().describe('测试用例说明'),
  isHidden: z.boolean().default(false).describe('是否为隐藏测试用例'),
});

export const codingExerciseSchema = z.object({
  type: z.literal('coding'),
  question: z.string().min(10).describe('题目描述'),
  starterCode: z.string().min(1).describe('起始代码'),
  solution: z.string().optional().describe('参考答案'),
  hints: z.array(z.string()).max(3).describe('提示（最多3条）'),
  testCases: z.array(testCaseSchema).min(1).describe('测试用例（至少1个）'),
  language: z.string().min(1).describe('编程语言，如 python, javascript'),
  difficulty: z.enum(['easy', 'medium', 'hard']).describe('难度'),
});

export const exerciseItemSchema = z.union([
  quizExerciseSchema,
  shortAnswerExerciseSchema,
  codingExerciseSchema,
]);

export const sectionExercisesSchema = z.object({
  exercises: z.array(exerciseItemSchema)
    .length(4)
    .describe('恰好4道练习题'),
});

export type QuizExercise = z.infer<typeof quizExerciseSchema>;
export type ShortAnswerExercise = z.infer<typeof shortAnswerExerciseSchema>;
export type CodingExercise = z.infer<typeof codingExerciseSchema>;
export type ExerciseItem = z.infer<typeof exerciseItemSchema>;
export type SectionExercises = z.infer<typeof sectionExercisesSchema>;
