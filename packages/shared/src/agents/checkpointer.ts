import {
  BaseCheckpointSaver,
  Checkpoint,
  CheckpointMetadata,
  CheckpointTuple,
  PendingWrite,
  ChannelVersions,
} from '@langchain/langgraph-checkpoint';
import { RunnableConfig } from '@langchain/core/runnables';
import { PrismaClient, GenerationStatus } from '@prisma/client';
import { logger } from '../core/logger.js';

// ============================================
// 轻量级 Checkpointer - State 只存储引用 ID
// 大数据存储在数据库表中
// ============================================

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
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    metadata: CheckpointMetadata,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    newVersions: ChannelVersions
  ): Promise<RunnableConfig> {
    try {
      const threadId = config.configurable?.thread_id;
      if (!threadId) throw new Error('thread_id is required');

      // 同步状态到 TutorialGeneration 表
      await this.syncStateToDatabase(threadId, checkpoint);

      // 保存轻量级 checkpoint（只包含必要字段）
      const lightweightCheckpoint = this.createLightweightCheckpoint(checkpoint);

      await this.prisma.langGraphCheckpoint.upsert({
        where: { threadId },
        create: {
          threadId,
          state: JSON.stringify(lightweightCheckpoint),
        },
        update: {
          state: JSON.stringify(lightweightCheckpoint),
          updatedAt: new Date(),
        },
      });

      return config;
    } catch (error) {
      logger.error(
        { err: error, threadId: config.configurable?.thread_id },
        'Failed to save checkpoint'
      );
      throw error;
    }
  }

  private async syncStateToDatabase(threadId: string, checkpoint: Checkpoint): Promise<void> {
    try {
      const values = checkpoint.channel_values as Record<string, unknown> | undefined;
      if (!values) return;

      const generationId = values.generationId as string;
      if (!generationId) return;

      // 同步关键字段到 TutorialGeneration 表
      const updateData: {
        currentChapterIndex?: number;
        status?: GenerationStatus;
        revisionAttempts?: any;
        researchApproved?: boolean;
        outlineApproved?: boolean;
        chaptersApproved?: boolean;
        exercisesApproved?: boolean;
      } = {};

      if (typeof values.currentChapterIndex === 'number') {
        updateData.currentChapterIndex = values.currentChapterIndex;
      }

      if (values.status) {
        updateData.status = values.status as GenerationStatus;
      }

      if (values.revisionAttempts) {
        updateData.revisionAttempts = values.revisionAttempts;
      }

      if (typeof values.researchApproved === 'boolean') {
        updateData.researchApproved = values.researchApproved;
      }
      if (typeof values.outlineApproved === 'boolean') {
        updateData.outlineApproved = values.outlineApproved;
      }
      if (typeof values.chaptersApproved === 'boolean') {
        updateData.chaptersApproved = values.chaptersApproved;
      }
      if (typeof values.exercisesApproved === 'boolean') {
        updateData.exercisesApproved = values.exercisesApproved;
      }

      if (Object.keys(updateData).length > 0) {
        await this.prisma.tutorialGeneration.upsert({
          where: { id: generationId },
          update: updateData,
          create: {
            id: generationId,
            topic: (values.topic as string) || 'Unknown',
            targetAudience: (values.targetAudience as string) || 'beginner',
            status: (values.status as GenerationStatus) || 'RESEARCHING',
            ...updateData,
          },
        });
      }
    } catch (error) {
      logger.error({ err: error, threadId }, 'Failed to sync state to database');
      // 不抛出错误，避免中断主流程
    }
  }

  private createLightweightCheckpoint(checkpoint: Checkpoint): Checkpoint {
    // 保存完整的 checkpoint 结构，确保 LangGraph 能正确恢复
    // 只过滤掉大型数据字段，保留所有必要的元数据字段
    const values = checkpoint.channel_values as Record<string, unknown> | undefined;

    if (!values) {
      return checkpoint;
    }

    // 保留轻量级字段（添加 clarification 相关字段以支持需求澄清流程）
    const lightweightValues: Record<string, unknown> = {
      generationId: values.generationId,
      topic: values.topic,
      targetAudience: values.targetAudience,
      currentChapterIndex: values.currentChapterIndex,
      status: values.status,
      revisionAttempts: values.revisionAttempts,
      finalStatus: values.finalStatus,
      // 需求澄清相关字段
      selectedScheme: values.selectedScheme,
      proposedSchemes: values.proposedSchemes,
      clarificationAnswers: values.clarificationAnswers,
      clarificationQuestions: values.clarificationQuestions,
      clarificationAttempts: values.clarificationAttempts,
      skillDescription: values.skillDescription,
      // 审核相关字段
      currentReviewStage: values.currentReviewStage,
      pendingReviewId: values.pendingReviewId,
      // 各阶段通过标记（用于幂等性检查）
      researchApproved: values.researchApproved,
      outlineApproved: values.outlineApproved,
      chaptersApproved: values.chaptersApproved,
      exercisesApproved: values.exercisesApproved,
    };

    // 返回完整的 checkpoint 结构，包含 LangGraph 所需的所有字段
    return {
      ...checkpoint,
      channel_values: lightweightValues,
    };
  }

  async putWrites(
    config: RunnableConfig,
    writes: PendingWrite[],
    taskId: string
  ): Promise<void> {
    logger.debug(
      { writes, taskId, threadId: config.configurable?.thread_id },
      'Checkpoint putWrites called'
    );
  }

  async deleteThread(threadId: string): Promise<void> {
    try {
      await this.prisma.langGraphCheckpoint.delete({
        where: { threadId },
      });
      logger.info({ threadId }, 'Deleted checkpoint thread');
    } catch {
      // 如果记录不存在，忽略错误
      logger.debug({ threadId }, 'No checkpoint found to delete');
    }
  }
}
