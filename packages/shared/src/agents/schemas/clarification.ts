import { z } from "zod";

export const ClarificationQuestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  type: z.enum(["single_choice", "multiple_choice", "text"]),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
});

export const QuestionsResponseSchema = z.object({
  questions: z.array(ClarificationQuestionSchema),
});

export const TutorialSchemeSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  targetAudience: z.string(),
  learningObjectives: z.array(z.string()),
  estimatedDuration: z.string(),
  prerequisites: z.array(z.string()),
  searchKeywords: z.array(z.string()),
});

export const SchemesResponseSchema = z.object({
  schemes: z.array(TutorialSchemeSchema),
});
