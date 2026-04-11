import { describe, it, expect, beforeEach } from 'vitest';
import { ChapterAIGenerationStatus, GenerationStatus } from '@prisma/client';
import { getTestPrisma, cleanDatabase } from '../setup.js';

const testPrisma = getTestPrisma();

describe('Course Database Operations', () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  describe('Course CRUD', () => {
    it('should create a course with basic fields', async () => {
      const course = await testPrisma.course.create({
        data: {
          title: 'Introduction to React',
          description: 'Learn React from scratch',
          slug: 'intro-to-react',
          order: 1,
        },
      });

      expect(course).toBeDefined();
      expect(course.id).toBeDefined();
      expect(course.title).toBe('Introduction to React');
      expect(course.isPublished).toBe(false);
    });

    it('should enforce unique slug constraint', async () => {
      await testPrisma.course.create({
        data: {
          title: 'Course 1',
          slug: 'unique-slug',
        },
      });

      await expect(
        testPrisma.course.create({
          data: {
            title: 'Course 2',
            slug: 'unique-slug',
          },
        })
      ).rejects.toThrow();
    });
  });

  describe('Course with Chapters', () => {
    it('should create course with chapters', async () => {
      // First create a generation for the chapter
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'Full Stack Development',
          targetAudience: 'beginner',
          status: GenerationStatus.PLANNING,
        },
      });

      const course = await testPrisma.course.create({
        data: {
          title: 'Full Stack Development',
          slug: 'full-stack-dev',
          chapters: {
            create: [
              {
                title: 'Introduction',
                slug: 'intro',
                content: 'Welcome to the course',
                difficulty: 'beginner',
                estimatedTime: 15,
                order: 1,
                generationId: generation.id,
              },
              {
                title: 'Getting Started',
                slug: 'getting-started',
                content: 'Setting up your environment',
                difficulty: 'beginner',
                estimatedTime: 30,
                order: 2,
                generationId: generation.id,
              },
            ],
          },
        },
        include: { chapters: true },
      });

      expect(course.chapters).toHaveLength(2);
      const orders = course.chapters.map(c => c.order).sort();
      expect(orders).toEqual([1, 2]);
    });

    it('should enforce unique chapter slug per course', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'Test Course',
          targetAudience: 'beginner',
          status: GenerationStatus.PLANNING,
        },
      });

      const course = await testPrisma.course.create({
        data: {
          title: 'Course',
          slug: 'course-1',
          chapters: {
            create: {
              title: 'Chapter 1',
              slug: 'chapter-slug',
              content: 'Content',
              difficulty: 'beginner',
              estimatedTime: 10,
              order: 1,
              generationId: generation.id,
            },
          },
        },
      });

      // Same slug in same course should fail
      await expect(
        testPrisma.chapter.create({
          data: {
            courseId: course.id,
            title: 'Chapter 2',
            slug: 'chapter-slug',
            content: 'Content',
            difficulty: 'beginner',
            estimatedTime: 10,
            order: 2,
            generationId: generation.id,
          },
        })
      ).rejects.toThrow();

      // Same slug in different course should work
      const course2 = await testPrisma.course.create({
        data: {
          title: 'Course 2',
          slug: 'course-2',
          chapters: {
            create: {
              title: 'Chapter 1',
              slug: 'chapter-slug',
              content: 'Content',
              difficulty: 'beginner',
              estimatedTime: 10,
              order: 1,
              generationId: generation.id,
            },
          },
        },
      });

      expect(course2).toBeDefined();
    });
  });

  describe('AI Generation Integration', () => {
    it('should create course from tutorial generation', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Hooks',
          targetAudience: 'beginner',
          status: GenerationStatus.APPROVED,
        },
      });

      const course = await testPrisma.course.create({
        data: {
          title: 'React Hooks',
          slug: 'react-hooks-gen',
          description: 'AI generated course on React Hooks',
          generation: {
            connect: { id: generation.id },
          },
          chapters: {
            create: [
              {
                title: 'useState Hook',
                slug: 'usestate-hook',
                content: 'The useState hook lets you add state...',
                difficulty: 'beginner',
                estimatedTime: 20,
                order: 1,
                generationId: generation.id,
                aiGenerationStatus: ChapterAIGenerationStatus.READY,
              },
            ],
          },
        },
        include: {
          generation: true,
          chapters: true,
        },
      });

      expect(course.generation).toBeDefined();
      expect(course.generation?.id).toBe(generation.id);
      expect(course.chapters[0].aiGenerationStatus).toBe(ChapterAIGenerationStatus.READY);
    });

    it('should track chapter AI generation status', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Course',
          targetAudience: 'beginner',
          status: GenerationStatus.WRITING,
        },
      });

      await testPrisma.course.create({
        data: {
          title: 'AI Generated Course',
          slug: 'ai-course',
          chapters: {
            create: [
              {
                title: 'Chapter 1',
                slug: 'ch-1',
                content: '',
                difficulty: 'intermediate',
                estimatedTime: 30,
                order: 1,
                generationId: generation.id,
                aiGenerationStatus: ChapterAIGenerationStatus.GENERATING,
              },
              {
                title: 'Chapter 2',
                slug: 'ch-2',
                content: '',
                difficulty: 'intermediate',
                estimatedTime: 30,
                order: 2,
                generationId: generation.id,
                aiGenerationStatus: ChapterAIGenerationStatus.NEEDS_REVISION,
              },
            ],
          },
        },
      });

      const generatingCount = await testPrisma.chapter.count({
        where: { aiGenerationStatus: ChapterAIGenerationStatus.GENERATING },
      });

      const needsRevisionCount = await testPrisma.chapter.count({
        where: { aiGenerationStatus: ChapterAIGenerationStatus.NEEDS_REVISION },
      });

      expect(generatingCount).toBe(1);
      expect(needsRevisionCount).toBe(1);
    });
  });

  describe('Chapter with Sections', () => {
    it('should create chapter with sections', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'Test Course',
          targetAudience: 'beginner',
          status: GenerationStatus.PLANNING,
        },
      });

      const course = await testPrisma.course.create({
        data: {
          title: 'Course with Sections',
          slug: 'course-sections',
          chapters: {
            create: {
              title: 'Chapter with Sections',
              slug: 'ch-sections',
              content: '',
              difficulty: 'intermediate',
              estimatedTime: 45,
              order: 1,
              generationId: generation.id,
              sections: {
                create: [
                  {
                    title: 'Introduction',
                    keyPoints: ['Point 1', 'Point 2'],
                    targetLength: 500,
                    order: 1,
                  },
                  {
                    title: 'Main Content',
                    keyPoints: ['Point 3', 'Point 4'],
                    targetLength: 1500,
                    order: 2,
                  },
                  {
                    title: 'Conclusion',
                    keyPoints: ['Point 5'],
                    targetLength: 300,
                    order: 3,
                  },
                ],
              },
            },
          },
        },
        include: {
          chapters: {
            include: { sections: true },
          },
        },
      });

      expect(course.chapters[0].sections).toHaveLength(3);
      expect(course.chapters[0].sections[0].order).toBe(1);
      expect(course.chapters[0].sections[1].order).toBe(2);
    });

    it('should update section content', async () => {
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'Test Course',
          targetAudience: 'beginner',
          status: GenerationStatus.PLANNING,
        },
      });

      const course = await testPrisma.course.create({
        data: {
          title: 'Course',
          slug: 'course-update-section',
          chapters: {
            create: {
              title: 'Chapter',
              slug: 'ch-update',
              content: '',
              difficulty: 'beginner',
              estimatedTime: 20,
              order: 1,
              generationId: generation.id,
              sections: {
                create: {
                  title: 'Section',
                  keyPoints: ['Point'],
                  targetLength: 500,
                  order: 1,
                },
              },
            },
          },
        },
        include: {
          chapters: {
            include: { sections: true },
          },
        },
      });

      const sectionId = course.chapters[0].sections[0].id;

      await testPrisma.section.update({
        where: { id: sectionId },
        data: {
          content: 'This is the generated content for the section.',
          status: 'COMPLETED',
        },
      });

      const updated = await testPrisma.section.findUnique({
        where: { id: sectionId },
      });

      expect(updated?.content).toContain('generated content');
      expect(updated?.status).toBe('COMPLETED');
    });
  });
});
