-- Remove targetAudience field from TutorialGeneration
ALTER TABLE "TutorialGeneration" DROP COLUMN IF EXISTS "targetAudience";
