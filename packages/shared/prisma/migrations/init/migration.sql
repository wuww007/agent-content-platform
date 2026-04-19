-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "ExerciseType" AS ENUM ('QUIZ', 'CODING', 'SHORT_ANSWER');

-- CreateEnum
CREATE TYPE "ExerciseRequirement" AS ENUM ('REQUIRED', 'OPTIONAL');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('PENDING', 'PASSED', 'FAILED', 'ERROR');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('OFFICIAL', 'GITHUB', 'EDUCATIONAL', 'COMMUNITY', 'FORUM', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ReviewStage" AS ENUM ('RESEARCH_REVIEW', 'OUTLINE_REVIEW', 'CHAPTER_REVIEW', 'EXERCISE_REVIEW');

-- CreateEnum
CREATE TYPE "ReviewAction" AS ENUM ('APPROVE', 'REJECT', 'REGENERATE');

-- CreateEnum
CREATE TYPE "GenerationStatus" AS ENUM ('RESEARCHING', 'PLANNING', 'WRITING', 'VALIDATING', 'PENDING_REVIEW', 'GENERATING_EXERCISES', 'APPROVED', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "ChapterAIGenerationStatus" AS ENUM ('MANUAL', 'OUTLINE', 'GENERATING', 'VALIDATING', 'READY', 'NEEDS_REVISION');

-- CreateEnum
CREATE TYPE "SectionStatus" AS ENUM ('PENDING', 'OUTLINED', 'EXPANDING', 'COMPLETED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationCode" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "used" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,

    CONSTRAINT "VerificationCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Course" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chapter" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "content" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "estimatedTime" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "generationId" TEXT,
    "originalContent" TEXT,
    "codeBlocks" JSONB,
    "validationIssues" JSONB,
    "revisionCount" INTEGER NOT NULL DEFAULT 0,
    "aiGenerationStatus" "ChapterAIGenerationStatus" NOT NULL DEFAULT 'MANUAL',
    "outlineDescription" TEXT,
    "keyPoints" JSONB,

    CONSTRAINT "Chapter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exercise" (
    "id" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "type" "ExerciseType" NOT NULL,
    "requirement" "ExerciseRequirement" NOT NULL DEFAULT 'REQUIRED',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "order" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "generationId" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Exercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuizExercise" (
    "id" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "correctAnswer" TEXT NOT NULL,
    "explanation" TEXT,

    CONSTRAINT "QuizExercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodingExercise" (
    "id" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "starterCode" TEXT NOT NULL,
    "solution" TEXT,
    "hints" TEXT[],

    CONSTRAINT "CodingExercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShortAnswerExercise" (
    "id" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "sampleAnswer" TEXT NOT NULL,
    "keyPoints" JSONB NOT NULL,
    "difficulty" TEXT NOT NULL,

    CONSTRAINT "ShortAnswerExercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestCase" (
    "id" TEXT NOT NULL,
    "codingExerciseId" TEXT NOT NULL,
    "input" TEXT NOT NULL,
    "expectedOutput" TEXT NOT NULL,
    "description" TEXT,
    "isHidden" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL,

    CONSTRAINT "TestCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProgress" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "isCompleted" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExerciseSubmission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'PENDING',
    "code" TEXT,
    "answer" TEXT,
    "aiFeedback" TEXT,
    "aiScore" INTEGER,
    "testResults" JSONB,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "timeSpent" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExerciseSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TutorialGeneration" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "targetAudience" TEXT NOT NULL DEFAULT 'developers',
    "status" "GenerationStatus" NOT NULL DEFAULT 'RESEARCHING',
    "skillDescription" TEXT,
    "courseId" TEXT,
    "threadId" TEXT,
    "currentChapterIndex" INTEGER NOT NULL DEFAULT 0,
    "revisionAttempts" JSONB,
    "outlineReviewResult" JSONB,
    "currentReviewStage" "ReviewStage",
    "currentReviewId" TEXT,
    "reviewFeedback" TEXT,
    "researchApproved" BOOLEAN NOT NULL DEFAULT false,
    "outlineApproved" BOOLEAN NOT NULL DEFAULT false,
    "chaptersApproved" BOOLEAN NOT NULL DEFAULT false,
    "exercisesApproved" BOOLEAN NOT NULL DEFAULT false,
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "reviewComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TutorialGeneration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchResult" (
    "id" TEXT NOT NULL,
    "generationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "content" TEXT,
    "relevanceScore" DOUBLE PRECISION,
    "sourceType" "SourceType" NOT NULL DEFAULT 'UNKNOWN',
    "domainScore" INTEGER NOT NULL DEFAULT 0,
    "isOfficial" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LangGraphCheckpoint" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LangGraphCheckpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GenerationReview" (
    "id" TEXT NOT NULL,
    "generationId" TEXT NOT NULL,
    "stage" "ReviewStage" NOT NULL,
    "reviewData" JSONB,
    "action" "ReviewAction",
    "comment" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "parentReviewId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GenerationReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Section" (
    "id" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "keyPoints" JSONB NOT NULL,
    "targetLength" INTEGER NOT NULL,
    "content" TEXT,
    "codeBlocks" JSONB,
    "status" "SectionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Section_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "VerificationCode_email_createdAt_idx" ON "VerificationCode"("email", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Course_slug_key" ON "Course"("slug");

-- CreateIndex
CREATE INDEX "Chapter_courseId_order_idx" ON "Chapter"("courseId", "order");

-- CreateIndex
CREATE INDEX "Chapter_generationId_idx" ON "Chapter"("generationId");

-- CreateIndex
CREATE UNIQUE INDEX "Chapter_courseId_slug_key" ON "Chapter"("courseId", "slug");

-- CreateIndex
CREATE INDEX "Exercise_chapterId_order_idx" ON "Exercise"("chapterId", "order");

-- CreateIndex
CREATE INDEX "Exercise_chapterId_type_idx" ON "Exercise"("chapterId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "QuizExercise_exerciseId_key" ON "QuizExercise"("exerciseId");

-- CreateIndex
CREATE UNIQUE INDEX "CodingExercise_exerciseId_key" ON "CodingExercise"("exerciseId");

-- CreateIndex
CREATE UNIQUE INDEX "ShortAnswerExercise_exerciseId_key" ON "ShortAnswerExercise"("exerciseId");

-- CreateIndex
CREATE INDEX "TestCase_codingExerciseId_order_idx" ON "TestCase"("codingExerciseId", "order");

-- CreateIndex
CREATE INDEX "UserProgress_userId_idx" ON "UserProgress"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserProgress_userId_chapterId_key" ON "UserProgress"("userId", "chapterId");

-- CreateIndex
CREATE INDEX "ExerciseSubmission_userId_exerciseId_idx" ON "ExerciseSubmission"("userId", "exerciseId");

-- CreateIndex
CREATE INDEX "ExerciseSubmission_createdAt_idx" ON "ExerciseSubmission"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TutorialGeneration_courseId_key" ON "TutorialGeneration"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX "TutorialGeneration_threadId_key" ON "TutorialGeneration"("threadId");

-- CreateIndex
CREATE INDEX "TutorialGeneration_status_idx" ON "TutorialGeneration"("status");

-- CreateIndex
CREATE INDEX "TutorialGeneration_createdAt_idx" ON "TutorialGeneration"("createdAt");

-- CreateIndex
CREATE INDEX "SearchResult_generationId_idx" ON "SearchResult"("generationId");

-- CreateIndex
CREATE UNIQUE INDEX "LangGraphCheckpoint_threadId_key" ON "LangGraphCheckpoint"("threadId");

-- CreateIndex
CREATE INDEX "GenerationReview_generationId_stage_idx" ON "GenerationReview"("generationId", "stage");

-- CreateIndex
CREATE INDEX "GenerationReview_generationId_createdAt_idx" ON "GenerationReview"("generationId", "createdAt");

-- CreateIndex
CREATE INDEX "Section_chapterId_idx" ON "Section"("chapterId");

-- CreateIndex
CREATE INDEX "Section_chapterId_order_idx" ON "Section"("chapterId", "order");

-- AddForeignKey
ALTER TABLE "VerificationCode" ADD CONSTRAINT "VerificationCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "TutorialGeneration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizExercise" ADD CONSTRAINT "QuizExercise_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodingExercise" ADD CONSTRAINT "CodingExercise_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShortAnswerExercise" ADD CONSTRAINT "ShortAnswerExercise_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestCase" ADD CONSTRAINT "TestCase_codingExerciseId_fkey" FOREIGN KEY ("codingExerciseId") REFERENCES "CodingExercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProgress" ADD CONSTRAINT "UserProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProgress" ADD CONSTRAINT "UserProgress_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseSubmission" ADD CONSTRAINT "ExerciseSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseSubmission" ADD CONSTRAINT "ExerciseSubmission_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TutorialGeneration" ADD CONSTRAINT "TutorialGeneration_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchResult" ADD CONSTRAINT "SearchResult_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "TutorialGeneration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationReview" ADD CONSTRAINT "GenerationReview_parentReviewId_fkey" FOREIGN KEY ("parentReviewId") REFERENCES "GenerationReview"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationReview" ADD CONSTRAINT "GenerationReview_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "TutorialGeneration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Section" ADD CONSTRAINT "Section_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

