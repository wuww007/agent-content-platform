import { GenerationStatus, ReviewStage } from '@prisma/client';
import { OutlineReviewResult } from './schemas/reviewer.js';

// ============================================
// 需求澄清阶段类型
// ============================================

export interface TutorialScheme {
  id: string;
  title: string;
  description: string;
  targetAudience: string;
  learningObjectives: string[];
  estimatedDuration: string;
  prerequisites: string[];
  searchKeywords: string[];
}

export interface ClarificationQuestion {
  id: string;
  text: string;
  type: 'single_choice' | 'multiple_choice' | 'text';
  options?: { value: string; label: string }[];
}

// ============================================
// 写作阶段类型
// ============================================

export type WritingPhase = 'outline' | 'expanding' | 'merging' | 'validatingChapter';

// ============================================
// 精简版状态定义 - 大数据存储在数据库表中
// State 只存储引用 ID 和进度信息
// ============================================

export interface TutorialGenState {
  // 基础信息
  generationId: string;
  topic: string;
  targetAudience: string;
  skillDescription?: string;  // 技能描述

  // 需求澄清阶段
  clarificationQuestions?: ClarificationQuestion[];
  clarificationAnswers?: Record<string, string>;
  proposedSchemes?: TutorialScheme[];
  selectedScheme?: TutorialScheme;
  clarificationAttempts?: number;

  // 进度追踪
  currentChapterIndex: number;
  status: GenerationStatus;

  // 修订记录: chapterId -> 修订次数
  revisionAttempts: Record<string, number>;

  // 大纲审阅结果
  reviewResult?: OutlineReviewResult;

  // 最终状态
  finalStatus?: GenerationStatus;

  // 迭代扩充写作流程
  writingPhase?: WritingPhase;
  currentSectionIndex?: number;
  // sections 已移至数据库 Section 表，不再存储在 state 中

  // 人工审核相关
  currentReviewStage?: ReviewStage;
  pendingReviewId?: string;
  reviewFeedback?: string;  // 上次审核的修改意见

  // 各阶段通过标记
  researchApproved?: boolean;
  outlineApproved?: boolean;
  chaptersApproved?: boolean;
  exercisesApproved?: boolean;
}

// ============================================
// State Schema 用于 LangGraph
// ============================================

export const StateSchema = {
  generationId: { value: null },
  topic: { value: null },
  targetAudience: { value: null },
  skillDescription: { value: null },
  clarificationQuestions: { value: null },
  clarificationAnswers: { value: null },
  proposedSchemes: { value: null },
  selectedScheme: { value: null },
  clarificationAttempts: { value: 0 },
  currentChapterIndex: { value: 0 },
  status: { value: null },
  revisionAttempts: { value: {} },
  finalStatus: { value: null },
  writingPhase: { value: null },
  currentSectionIndex: { value: 0 },
  // 人工审核相关
  currentReviewStage: { value: null },
  pendingReviewId: { value: null },
  reviewFeedback: { value: null },
  researchApproved: { value: false },
  outlineApproved: { value: false },
  chaptersApproved: { value: false },
  exercisesApproved: { value: false },
};

export function createInitialState(
  generationId: string,
  topic: string,
  targetAudience: string,
  skillDescription?: string
): TutorialGenState {
  return {
    generationId,
    topic,
    targetAudience,
    skillDescription,
    currentChapterIndex: 0,
    status: GenerationStatus.RESEARCHING,
    revisionAttempts: {},
  };
}

// ============================================
// 数据库模型类型（用于节点中查询数据）
// ============================================

export interface SearchResultData {
  id: string;
  title: string;
  url: string;
  snippet: string;
  content?: string | null;
}

export interface ChapterOutlineData {
  id: string;
  order: number;
  title: string;
  description: string | null;
  keyPoints: string[];
}

export interface ChapterContentData {
  id: string;
  order: number;
  title: string;
  content: string | null;
  codeBlocks: CodeBlockData[];
}

export interface CodeBlockData {
  language: string;
  code: string;
  description: string;
}

export interface SectionData {
  id: string;
  title: string;
  keyPoints: string[];
  targetLength: number;
  content?: string;
  codeBlocks?: CodeBlockData[];
}

export interface ValidationIssueData {
  type: 'accuracy' | 'completeness' | 'clarity' | 'code_quality';
  severity: 'error' | 'warning';
  description: string;
  suggestion: string;
}

export interface ValidationReportData {
  chapterId: string;
  issues: ValidationIssueData[];
  isPass: boolean;
}
