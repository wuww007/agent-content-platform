import { describe, it, expect, beforeEach } from 'vitest';
import { getTestPrisma, cleanDatabase } from '../setup.js';
import { PrismaCheckpointer } from '../../../src/agents/checkpointer.js';

import { Checkpoint } from '@langchain/langgraph-checkpoint';

const testPrisma = getTestPrisma();

describe('PrismaCheckpointer Integration', () => {
  let checkpointer: PrismaCheckpointer;

  beforeEach(async () => {
    await cleanDatabase();
    checkpointer = new PrismaCheckpointer(testPrisma);
  });


  describe('Checkpoint Save and Load', () => {
    it('should save a checkpoint to the database', async () => {
      const threadId = 'test-thread-1';
      const config = { configurable: { thread_id: threadId } };

      const checkpoint: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: 'gen-123',
          topic: 'React Hooks',
          status: 'RESEARCHING',
        },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint, { source: 'input', step: -1, parents: {} }, {});

      const saved = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId },
      });

      expect(saved).toBeDefined();
      expect(saved?.threadId).toBe(threadId);

      const savedState = JSON.parse(saved?.state || '{}');
      expect(savedState.channel_values.generationId).toBe('gen-123');
      expect(savedState.channel_values.topic).toBe('React Hooks');
    });

    it('should update an existing checkpoint', async () => {
      const threadId = 'test-thread-2';
      const config = { configurable: { thread_id: threadId } };

      const checkpoint1: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: 'gen-123',
          status: 'RESEARCHING',
        },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint1, { source: 'input', step: -1, parents: {} }, {});

      const checkpoint2: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: 'gen-123',
          status: 'PLANNING',
        },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint2, { source: 'input', step: -1, parents: {} }, {});

      const saved = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId },
      });

      const savedState = JSON.parse(saved?.state || '{}');
      expect(savedState.channel_values.status).toBe('PLANNING');
    });

    it('should retrieve a checkpoint by thread_id', async () => {
      const threadId = 'test-thread-3';
      const config = { configurable: { thread_id: threadId } };

      const checkpoint: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: 'gen-456',
          topic: 'TypeScript Basics',
          currentChapterIndex: 2,
        },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint, { source: 'input', step: -1, parents: {} }, {});

      const tuple = await checkpointer.getTuple(config);

      expect(tuple).toBeDefined();
      expect(tuple?.checkpoint.channel_values).toEqual(checkpoint.channel_values);
    });

    it('should return undefined for non-existent thread', async () => {
      const config = { configurable: { thread_id: 'non-existent' } };

      const tuple = await checkpointer.getTuple(config);

      expect(tuple).toBeUndefined();
    });

    it('should list checkpoints for a thread', async () => {
      const threadId = 'test-thread-4';
      const config = { configurable: { thread_id: threadId } };

      const checkpoint: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: 'gen-789',
          status: 'WRITING',
        },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint, { source: 'input', step: -1, parents: {} }, {});

      const tuples = [];
      for await (const tuple of checkpointer.list(config)) {
        tuples.push(tuple);
      }

      expect(tuples).toHaveLength(1);
      expect(tuples[0].checkpoint.channel_values.generationId).toBe('gen-789');
    });
  });

  describe('Lightweight Checkpoint', () => {
    it('should only store essential fields in lightweight checkpoint', async () => {
      const threadId = 'test-thread-5';
      const config = { configurable: { thread_id: threadId } };

      const checkpoint: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: 'gen-001',
          topic: 'Node.js',
          targetAudience: 'developer',
          currentChapterIndex: 5,
          status: 'WRITING',
          revisionAttempts: { 'chapter-1': 2 },
          // Large fields that should not be stored
          largeContent: 'x'.repeat(10000),
          sections: Array(100).fill({ content: 'test' }),
        },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint, { source: 'input', step: -1, parents: {} }, {});

      const saved = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId },
      });

      const savedState = JSON.parse(saved?.state || '{}');

      // Essential fields should be present
      expect(savedState.channel_values.generationId).toBe('gen-001');
      expect(savedState.channel_values.topic).toBe('Node.js');
      expect(savedState.channel_values.currentChapterIndex).toBe(5);

      // Large fields should not be in the lightweight checkpoint
      expect(savedState.channel_values.largeContent).toBeUndefined();
      expect(savedState.channel_values.sections).toBeUndefined();
    });
  });

  describe('State Sync to TutorialGeneration', () => {
    it('should sync state fields to TutorialGeneration table', async () => {
      // First create a TutorialGeneration record
      const generation = await testPrisma.tutorialGeneration.create({
        data: {
          topic: 'React Patterns',
          targetAudience: 'intermediate',
          status: 'RESEARCHING',
        },
      });

      const threadId = `thread-${generation.id}`;
      const config = { configurable: { thread_id: threadId } };

      const checkpoint: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: {
          generationId: generation.id,
          topic: 'React Patterns',
          currentChapterIndex: 3,
          status: 'WRITING',
          revisionAttempts: { 'chapter-1': 1, 'chapter-2': 2 },
        },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint, { source: 'input', step: -1, parents: {} }, {});

      const updated = await testPrisma.tutorialGeneration.findUnique({
        where: { id: generation.id },
      });

      expect(updated?.currentChapterIndex).toBe(3);
      expect(updated?.status).toBe('WRITING');
      expect(updated?.revisionAttempts).toEqual({ 'chapter-1': 1, 'chapter-2': 2 });
    });
  });

  describe('Delete Thread', () => {
    it('should delete checkpoint thread', async () => {
      const threadId = 'test-thread-delete';
      const config = { configurable: { thread_id: threadId } };

      const checkpoint: Checkpoint = {
        ts: new Date().toISOString(),
        channel_values: { generationId: 'gen-delete' },
        channel_versions: {},
        versions_seen: {},
        v: 1,
        id: 'test-checkpoint',
      };

      await checkpointer.put(config, checkpoint, { source: 'input', step: -1, parents: {} }, {});

      await checkpointer.deleteThread(threadId);

      const deleted = await testPrisma.langGraphCheckpoint.findUnique({
        where: { threadId },
      });

      expect(deleted).toBeNull();
    });
  });
});
