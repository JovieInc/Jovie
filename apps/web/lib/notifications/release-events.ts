import 'server-only';
import { captureWarning } from '@/lib/error-tracking';
import { trackServerEvent } from '@/lib/server-analytics';
import { logger } from '@/lib/utils/logger';

/**
 * Golden Path conversion for the release-email step: fan release
 * notifications were queued for a live release. Best effort; a lost event
 * never blocks or rolls back the queued notifications.
 */
export async function recordReleaseQueued(
  release: { readonly id: string; readonly creatorProfileId: string },
  queued: number
): Promise<void> {
  if (queued < 1) return;
  try {
    const delivery = await trackServerEvent('release_notifications_queued', {
      profileId: release.creatorProfileId,
      releaseId: release.id,
      queued,
    });
    if (!delivery.ok) {
      logger.warn('[release-events] queued event not recorded', {
        error: delivery.error,
      });
    }
  } catch (error) {
    void captureWarning(
      '[release-events] queued event not recorded',
      undefined,
      { operation: 'notifications/release-events' }
    );

    logger.warn('[release-events] queued event not recorded', { error });
  }
}
