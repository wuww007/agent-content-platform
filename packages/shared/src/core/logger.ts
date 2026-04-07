import pino from 'pino';

// 序列化 Error 对象
function errorSerializer(err: unknown): unknown {
  if (err instanceof Error) {
    return {
      name: err.name,
      message: err.message,
      stack: err.stack,
      // 包含其他可枚举属性
      ...Object.getOwnPropertyNames(err).reduce((acc, key) => {
        try {
          acc[key] = (err as unknown as Record<string, unknown>)[key];
        } catch {
          // 忽略不可访问的属性
        }
        return acc;
      }, {} as Record<string, unknown>),
    };
  }
  return err;
}

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
  serializers: {
    err: errorSerializer,
    error: errorSerializer,
  },
});
