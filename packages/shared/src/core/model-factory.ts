import type { ChatAnthropic } from '@langchain/anthropic';
import type { BaseLanguageModel } from '@langchain/core/language_models/base';

export interface ModelConfig {
  temperature: number;
  model?: string;
  maxTokens?: number;
}

// 简化的模型接口，用于测试注入 mock
export type SimpleModel = BaseLanguageModel;

export type ModelFactory = (config: ModelConfig) => ChatAnthropic | SimpleModel;

// 默认工厂：使用真实的 Anthropic 客户端
let defaultFactory: ModelFactory | undefined;

async function getDefaultFactory(): Promise<ModelFactory> {
  if (!defaultFactory) {
    const { createAnthropicClient } = await import('./anthropic-client.js');
    defaultFactory = (config: ModelConfig) => createAnthropicClient(config);
  }
  return defaultFactory;
}

// 当前使用的工厂（可被测试替换）
let currentFactory: ModelFactory | undefined;

/**
 * 获取模型实例
 * 使用当前配置的工厂创建模型
 */
export async function getModel(config: ModelConfig): Promise<ChatAnthropic | SimpleModel> {
  const factory = currentFactory || await getDefaultFactory();
  return factory(config);
}

/**
 * 设置模型工厂（用于测试注入 mock）
 * @param factory - 自定义工厂函数，设为 undefined 恢复默认
 */
export function setModelFactory(factory: ModelFactory | undefined): void {
  currentFactory = factory;
}

/**
 * 重置为默认工厂
 */
export function resetModelFactory(): void {
  currentFactory = undefined;
}
