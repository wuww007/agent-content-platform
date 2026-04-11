import { describe, it, expect, beforeEach } from 'vitest';
import { GenerationStatus, ReviewStage } from '@prisma/client';
import { getTestPrisma, cleanDatabase } from '../setup.js';

const testPrisma = getTestPrisma();

describe('TutorialGeneration Database Operations', () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  describe('CRUD Operations', () => {
    it('should create a new tutorial generation', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
        },
      });

      expect(generation).toBeDefined();
      expect(generation.id).toBeDefined();
      expect(generation.topic).toBe('React Hooks');
      expect(generation.targetAudience).toBe('beginner');
      expect(generation.status).toBe(GenerationStatus.RESEARCHING);
      expect(generation.currentChapterIndex).toBe(0);
    });

    it('should create generation with skill description', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'Advanced TypeScript',
          targetAudience: 'intermediate',
          skillDescription: 'Senior frontend developer position requiring TypeScript expertise',
          status: GenerationStatus.RESEARCHING,
        },
      });

      expect(generation.skillDescription).toBe('Senior frontend developer position requiring TypeScript expertise');
    });

    it('should update generation status', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
        },
      });

      const updated = await testPrisma.tutorialGeneration.update({
        where: { id: generation.id },
        data: { status: GenerationStatus.PLANNING },
      });

      expect(updated.status).toBe(GenerationStatus.PLANNING);
    });

    it('should store and retrieve clarification data', async () => {
      const clarificationQuestions = [
        {
          id: 'q1',
          text: 'What is your experience level with React?',
          type: 'single_choice',
          options: [
            { value: 'beginner', label: 'Beginner' },
            { value: 'intermediate', label: 'Intermediate' },
          ],
        },
      ];

      const clarificationAnswers = { q1: 'beginner' };

      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
          clarificationQuestions,
          clarificationAnswers,
        },
      });

      const found = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(found?.clarificationQuestions).toEqual(clarificationQuestions);
      expect(found?.clarificationAnswers).toEqual(clarificationAnswers);
    });
  });

  describe('Relations', () => {
    it('should create generation with search results', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
          searchResults: {
            create: [
              {
                title: 'React Hooks Documentation',
                url: 'https://react.dev/reference/react',
                snippet: 'Official React documentation for hooks',
                isOfficial: true,
                sourceType: 'OFFICIAL',
                domainScore: 95,
              },
              {
                title: 'React Hooks Tutorial',
                url: 'https://example.com/tutorial',
                snippet: 'A comprehensive tutorial on React hooks',
                isOfficial: false,
                sourceType: 'COMMUNITY',
                domainScore: 70,
              },
            ],
          },
        },
        include: { searchResults: true },
      });

      expect(generation.searchResults).toHaveLength(2);
      expect(generation.searchResults[0].isOfficial).toBe(true);
      expect(generation.searchResults[1].isOfficial).toBe(false);
    });

    it('should create generation with review records', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.RESEARCH_REVIEW,
          reviews: {
            create: [
              {
                stage: ReviewStage.RESEARCH_REVIEW,
                reviewData: {
                  searchResults: [],
                  totalFound: 10,
                  selectedCount: 5,
                },
              },
            ],
          },
        },
        include: { reviews: true },
      });

      expect(generation.reviews).toHaveLength(1);
      expect(generation.reviews[0].stage).toBe(ReviewStage.RESEARCH_REVIEW);
    });

    it('should cascade delete search results when generation is deleted', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
          searchResults: {
            create: [
              {
                title: 'React Hooks',
                url: 'https://example.com',
                snippet: 'Test snippet',
              },
            ],
          },
        },
        include: { searchResults: true },
      });

      await testPrisma.tutorialGeneration.delete({
        where: { id: generation.id },
      });

      const searchResultCount = await testPrisma.searchResult.count({
        where: { generationId: generation.id },
      });

      expect(searchResultCount).toBe(0);
    });
  });

  describe('State Tracking', () => {
    it('should track current chapter index', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.WRITING,
          currentChapterIndex: 3,
        },
      });

      expect(generation.currentChapterIndex).toBe(3);
    });

    it('should track revision attempts', async () => {
      const revisionAttempts = {
        'chapter-1': 2,
        'chapter-2': 1,
      };

      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.VALIDATING,
          revisionAttempts,
        },
      });

      expect(generation.revisionAttempts).toEqual(revisionAttempts);
    });

    it('should track approval flags', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.WRITING,
          researchApproved: true,
          outlineApproved: true,
        },
      });

      expect(generation.researchApproved).toBe(true);
      expect(generation.outlineApproved).toBe(true);
      expect(generation.chaptersApproved).toBe(false);
    });
  });

  describe('Queries', () => {
    it('should find generations by status', async () => {
      await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.RESEARCHING,
        },
      });

      await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'TypeScript Basics',
          targetAudience: 'beginner',
          status: GenerationStatus.PENDING_REVIEW,
        },
      });

      const researchingCount = await testPrisma.tutorialGeneration.count({
        where: { status: GenerationStatus.RESEARCHING },
      });

      const pendingCount = await testPrisma.tutorialGeneration.count({
        where: { status: GenerationStatus.PENDING_REVIEW },
      });

      expect(researchingCount).toBe(1);
      expect(pendingCount).toBe(1);
    });

    it('should find generation with related data', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.PENDING_REVIEW,
          currentReviewStage: ReviewStage.OUTLINE_REVIEW,
          searchResults: {
            create: [
              {
                title: 'React Documentation',
                url: 'https://react.dev',
                snippet: 'Official docs',
              },
            ],
          },
        },
        include: {
          searchResults: true,
          reviews: true,
        },
      });

      const found = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
        include: {
          searchResults: true,
          reviews: true,
        },
      });

      expect(found?.searchResults).toHaveLength(1);
      expect(found?.status).toBe(GenerationStatus.PENDING_REVIEW);
    });
  });
});
