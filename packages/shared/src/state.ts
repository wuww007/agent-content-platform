import { GenerationStatus } from '@prisma/client';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface ChapterOutline {
  order: number;
  title: string;
  description: string;
  keyPoints: string[];
  estimatedReadTime: number;
}

export interface CodeBlock {
  language: string;
  code: string;
  description: string;
}

export interface ChapterContent {
  order: number;
  title: string;
  content: string;
  codeBlocks: CodeBlock[];
}

export interface ValidationIssue {
  type: 'accuracy' | 'completeness' | 'clarity' | 'code_quality';
  severity: 'error' | 'warning';
  description: string;
  suggestion: string;
}

export interface ValidationReport {
  chapterOrder: number;
  issues: ValidationIssue[];
  isPass: boolean;
}

export interface TutorialGenState {
  topic: string;
  targetAudience: string;
  searchResults: SearchResult[];
  outline: ChapterOutline[];
  chapters: ChapterContent[];
  validationReports: ValidationReport[];
  currentChapterIndex: number;
  revisionAttempts: Record<number, number>;
  generationId?: string;
  finalStatus?: GenerationStatus;
}

export const StateSchema = {
  topic: { value: null },
  targetAudience: { value: null },
  searchResults: { value: [] },
  outline: { value: [] },
  chapters: { value: [] },
  validationReports: { value: [] },
  currentChapterIndex: { value: 0 },
  revisionAttempts: { value: {} },
  generationId: { value: null },
  finalStatus: { value: null },
};

export function createInitialState(topic: string, targetAudience: string): TutorialGenState {
  return {
    topic,
    targetAudience,
    searchResults: [],
    outline: [],
    chapters: [],
    validationReports: [],
    currentChapterIndex: 0,
    revisionAttempts: {},
  };
}
