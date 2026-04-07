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
      logger.error({ err: error, config }, 'Failed to load checkpoint tuple');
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
      logger.error({ err: error, config }, 'Failed to list checkpoints');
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

      // Truncate large content in checkpoint to avoid database limits
      const truncatedCheckpoint = this.truncateCheckpoint(checkpoint);

      await this.prisma.langGraphCheckpoint.upsert({
        where: { threadId },
        create: {
          threadId,
          state: JSON.stringify(truncatedCheckpoint),
        },
        update: {
          state: JSON.stringify(truncatedCheckpoint),
          updatedAt: new Date(),
        },
      });

      return config;
    } catch (error) {
      logger.error({ err: error, threadId: config.configurable?.thread_id }, 'Failed to save checkpoint');
      throw error;
    }
  }

  private truncateCheckpoint(checkpoint: Checkpoint): Checkpoint {
    // Don't truncate - store full checkpoint
    // Only truncate if it would exceed a reasonable size (1MB)
    const serialized = JSON.stringify(checkpoint);
    if (serialized.length > 1024 * 1024) {
      // Deep clone and truncate only content fields
      const truncated = JSON.parse(serialized);

      if (truncated.channel_values) {
        // Truncate chapter content but preserve outline
        if (truncated.channel_values.chapters && Array.isArray(truncated.channel_values.chapters)) {
          truncated.channel_values.chapters = truncated.channel_values.chapters.map((ch: { content?: string; title?: string } & Record<string, unknown>) => ({
            ...ch,
            content: ch.content ? ch.content.substring(0, 500) + '...[truncated]' : '',
          }));
        }

        // Limit search results to 10
        if (truncated.channel_values.searchResults && Array.isArray(truncated.channel_values.searchResults)) {
          truncated.channel_values.searchResults = truncated.channel_values.searchResults.slice(0, 10);
        }
      }

      return truncated;
    }

    return checkpoint;
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string): Promise<void> {
    // Store writes if needed - for now, we can log them
    logger.debug({ writes, taskId, threadId: config.configurable?.thread_id }, 'Checkpoint putWrites called');
  }
}
