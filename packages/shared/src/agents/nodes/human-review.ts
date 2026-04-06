import { TutorialGenState } from '../state.js';
import { logger } from '../../core/logger.js';

export async function humanReviewNode(
  state: TutorialGenState
): Promise<Partial<TutorialGenState>> {
  logger.info({ generationId: state.generationId }, 'Waiting for human review');

  // This node is an interrupt point - execution pauses here
  // Status should already be PENDING_REVIEW from a previous update
  return {};
}
