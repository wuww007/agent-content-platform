-- CreateTable
CREATE TABLE "SharedMaterial" (
    "id" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "tags" TEXT[],
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL DEFAULT 'UNKNOWN',
    "domainScore" INTEGER NOT NULL DEFAULT 0,
    "isOfficial" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "lastRelevanceCheckAt" TIMESTAMP(3),
    "lastRelevanceResult" BOOLEAN,

    CONSTRAINT "SharedMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SharedMaterial_url_key" ON "SharedMaterial"("url");

-- CreateIndex
CREATE INDEX "SharedMaterial_tags_idx" ON "SharedMaterial"("tags");

-- CreateIndex
CREATE INDEX "SharedMaterial_lastUsedAt_idx" ON "SharedMaterial"("lastUsedAt");

-- CreateIndex
CREATE INDEX "SharedMaterial_url_idx" ON "SharedMaterial"("url");
