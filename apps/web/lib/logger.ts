import { logger as sharedLogger } from '@agent/shared';

export const logger = sharedLogger;

export function createRequestLogger(requestId: string) {
  return logger.child({ requestId });
}
