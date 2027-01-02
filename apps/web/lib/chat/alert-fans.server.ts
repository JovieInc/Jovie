import 'server-only';

import { countConfirmedSubscribers } from '@/lib/db/queries/analytics';
import { logger } from '@/lib/utils/logger';

/**
 * Fans with Jovie Alerts on. Null when the read fails, so the chat says
 * "Not measured" instead of a false zero.
 */
export async function readAlertFans(profileId: string): Promise<number | null> {
  try {
    return await countConfirmedSubscribers(profileId);
  } catch (error) {
    logger.warn('Alerts count unavailable for chat context', {
      profileId,
      error,
    });
    return null;
  }
}
