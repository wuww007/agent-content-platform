-- Remove denormalized Chapter content fields (now stored in Section)
ALTER TABLE "Chapter" DROP COLUMN IF EXISTS "content";
ALTER TABLE "Chapter" DROP COLUMN IF EXISTS "originalContent";
ALTER TABLE "Chapter" DROP COLUMN IF EXISTS "codeBlocks";

-- Remove Section.codeBlocks and add Section.publishedContent for draft/publish separation
ALTER TABLE "Section" DROP COLUMN IF EXISTS "codeBlocks";
ALTER TABLE "Section" ADD COLUMN "publishedContent" TEXT;
