-- AlterEnum
ALTER TYPE "ReviewStage" ADD VALUE 'REQUIREMENT_CLARIFICATION';

-- AlterTable
ALTER TABLE "TutorialGeneration" ADD COLUMN     "clarificationAnswers" JSONB,
ADD COLUMN     "clarificationAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "clarificationQuestions" JSONB,
ADD COLUMN     "proposedSchemes" JSONB,
ADD COLUMN     "selectedScheme" JSONB;
