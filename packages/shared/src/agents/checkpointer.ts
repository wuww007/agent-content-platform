import { BaseCheckpointSaver, Checkpoint, CheckpointMetadata, CheckpointTuple, PendingWrite, ChannelVersions } from '@langchain/langgraph-checkpoint';
import { RunnableConfig } from '@langchain/core/runnables';
import { PrismaClient } from '@prisma/client';
import { logger } from '../core/logger.js';

export class PrismaCheckpointer extends BaseCheckpointSaver {
  constructor(private prisma: PrismaClient) {
    super();
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    try {
      const threadId = config.configurable?.thread_id;
      if (!threadId) return undefined;

      const record = await this.prisma.langGraphCheckpoint.findUnique({
        where: { threadId },
      });

      if (!record) return undefined;

      const checkpoint = JSON.parse(record.state) as Checkpoint;
      const metadata: CheckpointMetadata = {
        source: 'input',
        step: -1,
        writes: null,
        parents: {},
      };
      return {
        config,
        checkpoint,
        metadata,
      };
    } catch (error) {
      logger.error({ error, config }, 'Failed to load checkpoint tuple');
      return undefined;
    }
  }

  async *list(config: RunnableConfig): AsyncGenerator<CheckpointTuple> {
    try {
      const threadId = config.configurable?.thread_id;
      if (!threadId) return;

      const record = await this.prisma.langGraphCheckpoint.findUnique({
        where: { threadId },
      });

      if (record) {
        const checkpoint = JSON.parse(record.state) as Checkpoint;
        const metadata: CheckpointMetadata = {
          source: 'input',
          step: -1,
          writes: null,
          parents: {},
        };
        yield {
          config,
          checkpoint,
          metadata,
        };
      }
    } catch (error) {
      logger.error({ error, config }, 'Failed to list checkpoints');
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    newVersions: ChannelVersions
  ): Promise<RunnableConfig> {
    try {
      const threadId = config.configurable?.thread_id;
      if (!threadId) throw new Error('thread_id is required');

      await this.prisma.langGraphCheckpoint.upsert({
        where: { threadId },
        create: {
          threadId,
          state: JSON.stringify(checkpoint),
        },
        update: {
          state: JSON.stringify(checkpoint),
          updatedAt: new Date(),
        },
      });

      return config;
    } catch (error) {
      logger.error({ error, threadId: config.configurable?.thread_id }, 'Failed to save checkpoint');
      throw error;
    }
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string): Promise<void> {
    // Store writes if needed - for now, we can log them
    logger.debug({ writes, taskId, threadId: config.configurable?.thread_id }, 'Checkpoint putWrites called');
  }
}
