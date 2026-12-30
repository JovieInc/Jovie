import 'server-only';

/**
 * Queues the recheck for a claim held because Spotify could not confirm reach
 * (JOV-16140), and alerts. Kept apart from `reach-recheck.server.ts`, which
 * reads reach through `claim-verification.server.ts`, so the claim path can
 * queue a recheck without an import cycle.
 */

import { enqueueOpenRetryJob } from '@/lib/ingestion/jobs/open-retry-job';
import {
  reportSafely,
  sendSpotifyOutageSlackAlert,
} from '@/lib/onboarding/spotify-import-retry';
import { CLAIM_REACH_RECHECK_JOB_TYPE } from './reach-hold';

const outageKey = 'claim:spotify:outage';

export async function markClaimSpotifyRecovered() {
  const { getRedis } = await import('@/lib/redis');
  await getRedis()?.del(outageKey);
}

async function firstOutageAlert() {
  const { getRedis } = await import('@/lib/redis');
  const redis = getRedis();
  return (
    !redis || (await redis.set(outageKey, 1, { nx: true, ex: 604800 })) === 'OK'
  );
}

export function enqueueClaimReachRecheck(
  creatorProfileId: string,
  spotifyArtistId: string | null
) {
  return enqueueOpenRetryJob({
    jobType: CLAIM_REACH_RECHECK_JOB_TYPE,
    subjectId: creatorProfileId,
    payload: { creatorProfileId, spotifyArtistId },
  });
}

/**
 * Called when a claim is held: queue the recheck and alert loudly, since a
 * held claim means a real artist hit the outage. Never throws.
 */
export async function queueClaimReachRecheck(
  creatorProfileId: string,
  spotifyArtistId: string | null
): Promise<void> {
  let jobId: string | null = null;
  try {
    jobId = await enqueueClaimReachRecheck(creatorProfileId, spotifyArtistId);
  } catch (error) {
    await reportSafely('Failed to queue claim reach recheck', error, {
      creatorProfileId,
      spotifyArtistId,
    });
  }
  if (!(await firstOutageAlert().catch(() => true))) return;
  await reportSafely(
    'Spotify could not confirm reach; claim held until it answers',
    new Error('Claim held: Spotify reach unconfirmed'),
    {
      alert: 'spotify_signup_degraded',
      creatorProfileId,
      spotifyArtistId,
      recheckJobId: jobId,
    },
    'critical'
  );
  await sendSpotifyOutageSlackAlert(
    jobId
      ? 'Spotify could not confirm an artist at sign-up. The claim is held and finishes automatically once Spotify answers.'
      : 'Spotify could not confirm an artist at sign-up. The claim is held, and queuing its recheck FAILED; the drain sweep will retry it.'
  );
}
