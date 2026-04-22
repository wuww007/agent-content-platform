-- Remove targetAudience field from TutorialGeneration model
ALTER TABLE "TutorialGeneration" DROP COLUMN IF EXISTS "targetAudience";
