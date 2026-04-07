import { z } from 'zod';

// Re-export reviewer schemas
export * from './reviewer.js';

export const outlineChapterSchema = z.object({
  order: z.number().int().positive().describe('章节顺序编号，从1开始'),
  title: z.string().min(1).max(200).describe('章节标题'),
  description: z.string().min(10).max(1000).describe('章节描述'),
  keyPoints: z.array(z.string()).min(1).max(10).describe('关键知识点列表'),
  estimatedReadTime: z.number().int().min(1).max(120).describe('预计阅读时间（分钟）'),
});

export const outlineSchema = z.object({
  chapters: z
    .array(outlineChapterSchema)
    .min(8)
    .max(20)
    .describe('课程大纲章节列表（根据topic复杂度，8-20章，优先细粒度拆分）'),
});

export const codeBlockSchema = z.object({
  language: z.string().min(1).describe('代码语言'),
  code: z.string().min(1).describe('代码内容'),
  description: z.string().describe('代码说明'),
});

export const chapterContentSchema = z.object({
  content: z.string().min(100).describe('章节正文内容（Markdown格式）'),
  codeBlocks: z
    .array(codeBlockSchema)
    .optional()
    .describe('代码块列表'),
});

export const sectionSchema = z.object({
  id: z.string().min(1).describe('小节唯一标识'),
  title: z.string().min(1).max(200).describe('小节标题'),
  keyPoints: z.array(z.string()).min(1).max(5).describe('小节要点列表'),
  targetLength: z.number().int().min(300).max(1000).describe('目标字数'),
});

export const chapterSectionsOutlineSchema = z.object({
  sections: z.array(sectionSchema).min(3).max(10).describe('章节小节列表（细粒度拆分，3-10小节）'),
});

export const sectionContentSchema = z.object({
  content: z.string().min(200).describe('小节正文内容'),
  codeBlocks: z.array(codeBlockSchema).optional().describe('代码块列表'),
});

export type OutlineChapter = z.infer<typeof outlineChapterSchema>;
export type OutlineOutput = z.infer<typeof outlineSchema>;
export type CodeBlock = z.infer<typeof codeBlockSchema>;
export type ChapterContentOutput = z.infer<typeof chapterContentSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type ChapterSectionsOutline = z.infer<typeof chapterSectionsOutlineSchema>;
export type SectionContent = z.infer<typeof sectionContentSchema>;
