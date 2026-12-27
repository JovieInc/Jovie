/**
 * Sign-up keeps working when Spotify is down (JOV-16140).
 *
 * The onboarding connect step attaches the Spotify identity and creates the
 * account before it imports anything from Spotify. When that import fails
 * (Spotify unreachable, 403, rate limited), the account stays created and
 * this module queues the artist data fetch on the ingestion queue to retry
 * with backoff, and raises a loud alert (Sentry at critical + Slack) so an
 * outage is seen the first time a real artist hits it.
 *
 * Queuing and alerting are best-effort and never throw: a failure to queue
 * or alert must not turn a degraded sign-up into a failed one.
 */

import { and, sql as drizzleSql, eq, gte, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import type { SpotifyImportResult } from '@/lib/discography/spotify-import';
import { captureError } from '@/lib/error-tracking';
import {
  enqueueOpenRetryJob,
  IngestionRetryLaterError,
  noOpenRetryJob,
  RETRY_SWEEP_BATCH,
} from '@/lib/ingestion/jobs/open-retry-job';

export const SPOTIFY_IMPORT_RETRY_JOB_TYPE = 'spotify_import_retry';

/**
 * How far back the failed-import sweep looks. Longer than the shared week:
 * the sweep only starts once this code is deployed, and sign-ups that failed
 * in an outage before then must still be in reach when it first runs.
 */
export const SPOTIFY_IMPORT_SWEEP_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** The oldest profile update the failed-import sweep still picks up. */
export function spotifyImportSweepSince(now: Date): Date {
  return new Date(now.getTime() - SPOTIFY_IMPORT_SWEEP_WINDOW_MS);
}

/** Thrown by the retry job while Spotify still fails, so it backs off long. */
export class SpotifyImportStillFailingError extends IngestionRetryLaterError {
  constructor(message: string) {
    super(message);
    this.name = 'SpotifyImportStillFailingError';
  }
}

export const spotifyImportRetryPayloadSchema = z.object({
  creatorProfileId: z.string().min(1),
  spotifyArtistId: z.string().min(1),
  privateUserId: z.string().min(1).optional(),
  dedupKey: z.string().optional(),
});

type SpotifyImportRetryPayload = z.infer<
  typeof spotifyImportRetryPayloadSchema
>;

/** captureError that can never throw into the sign-up path. */
export async function reportSafely(
  ...args: Parameters<typeof captureError>
): Promise<void> {
  try {
    await captureError(...args);
  } catch {
    // Alerting is best-effort here; the sign-up keeps going.
  }
}

function describeCause(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === 'string' && cause.length > 0) return cause;
  return 'unknown';
}

/**
 * The onboarding import status shown while the catalog loads. Failed only when
 * nothing came back: a partial import still gives the artist a catalog.
 */
export function deriveSpotifyImportStatus(result: SpotifyImportResult) {
  const skippedAll =
    result.total > 0 &&
    result.imported === 0 &&
    result.releases.length === 0 &&
    (result.sharedAlbums ?? 0) + (result.inFlightAlbums ?? 0) >= result.total;
  if (skippedAll) return 'failed' as const;
  if (result.success || result.releases.length > 0 || result.imported > 0) {
    return 'complete' as const;
  }

  return 'failed' as const;
}

/**
 * The one writer of `settings.spotifyImportStatus` outside the connect step's
 * own claim write. Throws on failure; callers in error paths catch.
 */
export async function setSpotifyImportStatus(
  profileId: string,
  status: 'complete' | 'failed',
  total?: number,
  spotifyArtistId?: string
): Promise<boolean> {
  const patch = {
    spotifyImportStatus: status,
    ...(total === undefined ? {} : { spotifyImportTotal: total }),
  };
  const [updated] = await db
    .update(creatorProfiles)
    .set({
      // Merge at write time so a concurrent payment or claim update survives.
      settings: drizzleSql`COALESCE(${creatorProfiles.settings}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(creatorProfiles.id, profileId),
        spotifyArtistId === undefined
          ? undefined
          : eq(creatorProfiles.spotifyId, spotifyArtistId)
      )
    )
    .returning({ id: creatorProfiles.id });
  return Boolean(updated);
}

/** Record that the onboarding Spotify import failed. Never throws. */
export async function markSpotifyImportFailed(
  profileId: string
): Promise<void> {
  try {
    await setSpotifyImportStatus(profileId, 'failed');
  } catch {
    // Best-effort update inside the error path.
  }
}

/**
 * Queue the import job without alerting: for callers that link the identity
 * outside the connect step (a held claim finished once Spotify answers).
 * Throws on database failure.
 */
export function enqueueSpotifyImportRetry(
  payload: SpotifyImportRetryPayload
): Promise<string | null> {
  return enqueueOpenRetryJob({
    jobType: SPOTIFY_IMPORT_RETRY_JOB_TYPE,
    subjectId: payload.creatorProfileId,
    payload,
  });
}

/** Slack alert for a Spotify outage that reached a sign-up. Never throws. */
export async function sendSpotifyOutageSlackAlert(text: string): Promise<void> {
  try {
    const { sendSlackMessage } = await import(
      '@/lib/notifications/providers/slack'
    );
    await sendSlackMessage({ text: `🚨 ${text}` });
  } catch {
    // Sentry still carries the alert.
  }
}

/**
 * After the onboarding Spotify import fails: queue the retry and alert.
 * Call only once the account and Spotify identity are persisted. Never throws.
 */
export async function queueSpotifyImportRetry(
  creatorProfileId: string,
  artist: { readonly spotifyArtistId: string },
  cause: unknown
): Promise<void> {
  const reason = Array.isArray(cause)
    ? cause.join('; ') || 'Spotify import returned no releases'
    : describeCause(cause);
  const payload: SpotifyImportRetryPayload = {
    creatorProfileId,
    spotifyArtistId: artist.spotifyArtistId,
  };
  let retryJobId: string | null = null;
  try {
    retryJobId = await enqueueSpotifyImportRetry(payload);
  } catch (error) {
    await reportSafely(
      'Failed to queue onboarding Spotify import retry',
      error,
      {
        creatorProfileId,
        spotifyArtistId: artist.spotifyArtistId,
      }
    );
  }

  await reportSafely(
    'Spotify unavailable during sign-up; artist import queued for retry',
    cause instanceof Error ? cause : new Error(reason),
    {
      alert: 'spotify_signup_degraded',
      creatorProfileId,
      spotifyArtistId: artist.spotifyArtistId,
      retryJobId,
    },
    'critical'
  );

  const queued = retryJobId
    ? 'The artist data import is queued to retry.'
    : 'Queuing the retry FAILED; this artist needs a manual re-import.';
  await sendSpotifyOutageSlackAlert(
    `Spotify import failed during sign-up. The account was created. ${queued} Reason: ${reason.slice(0, 200)}`
  );
}

/**
 * Self-healing sweep, run on every ingestion queue drain: queue a retry for
 * each claimed profile whose onboarding Spotify import failed in the last
 * 30 days and has no open retry for that artist. This picks up sign-ups that failed
 * before retries existed and any failure that slipped past the connect step.
 * Exhausted jobs may receive a successor inside that bounded window; an open
 * job is never duplicated. Returns how many were queued; never throws.
 */
export async function requeueFailedSpotifyImports(
  now: Date = new Date()
): Promise<number> {
  try {
    const since = spotifyImportSweepSince(now);
    const candidates = await db
      .select({
        id: creatorProfiles.id,
        spotifyId: creatorProfiles.spotifyId,
      })
      .from(creatorProfiles)
      .where(
        and(
          drizzleSql`${creatorProfiles.settings}->>'spotifyImportStatus' = 'failed'`,
          isNotNull(creatorProfiles.spotifyId),
          eq(creatorProfiles.isClaimed, true),
          gte(creatorProfiles.updatedAt, since),
          noOpenRetryJob(
            SPOTIFY_IMPORT_RETRY_JOB_TYPE,
            creatorProfiles.id,
            creatorProfiles.spotifyId
          )
        )
      )
      .limit(RETRY_SWEEP_BATCH);

    let queued = 0;
    for (const candidate of candidates) {
      if (!candidate.spotifyId) continue;
      const jobId = await enqueueSpotifyImportRetry({
        creatorProfileId: candidate.id,
        spotifyArtistId: candidate.spotifyId,
      });
      if (jobId) queued += 1;
    }

    if (queued > 0) {
      await reportSafely(
        'Re-queued failed onboarding Spotify imports',
        new Error(`${queued} failed onboarding Spotify imports re-queued`),
        { alert: 'spotify_signup_degraded', queued },
        'warning'
      );
    }
    return queued;
  } catch (error) {
    await reportSafely('Failed onboarding Spotify import sweep failed', error);
    return 0;
  }
}
