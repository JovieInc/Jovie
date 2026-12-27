/**
 * Retry for the onboarding Spotify import (JOV-16140). Queued by
 * `queueSpotifyImportRetry` when the import failed at sign-up; the ingestion
 * scheduler re-runs it with backoff until Spotify answers or the attempts run
 * out. Throwing is the retry signal; returning means done or nothing to do.
 */

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { syncReleasesFromSpotify } from '@/lib/discography/spotify-import';
import { enrichProfileFromDsp } from '@/lib/dsp-enrichment/jobs';
import { captureError } from '@/lib/error-tracking';
import {
  enqueueDspArtistDiscoveryJob,
  enqueueMusicFetchEnrichmentJob,
} from '@/lib/ingestion/jobs';
import {
  deriveSpotifyImportStatus,
  SpotifyImportStillFailingError,
  setSpotifyImportStatus,
  spotifyImportRetryPayloadSchema,
} from '@/lib/onboarding/spotify-import-retry';

export interface SpotifyImportRetryResult {
  readonly creatorProfileId: string;
  readonly outcome: 'imported' | 'skipped';
  readonly imported: number;
}

async function runFollowUps(
  creatorProfileId: string,
  spotifyArtistId: string
): Promise<void> {
  const followUps = await Promise.allSettled([
    enrichProfileFromDsp(creatorProfileId, 'spotify'),
    enqueueDspArtistDiscoveryJob({ creatorProfileId, spotifyArtistId }),
    enqueueMusicFetchEnrichmentJob({
      creatorProfileId,
      spotifyUrl: `https://open.spotify.com/artist/${encodeURIComponent(spotifyArtistId)}`,
    }),
  ]);
  for (const followUp of followUps) {
    if (followUp.status === 'rejected') {
      await captureError(
        'Follow-up after Spotify import retry failed',
        followUp.reason,
        { creatorProfileId, spotifyArtistId }
      );
    }
  }
}

export async function processSpotifyImportRetryJob(
  rawPayload: unknown
): Promise<SpotifyImportRetryResult> {
  const payload = spotifyImportRetryPayloadSchema.parse(rawPayload);
  const { creatorProfileId, spotifyArtistId } = payload;

  if (payload.privateUserId) {
    const { runOnboardingCatalogImport } = await import(
      '@/lib/onboarding/catalog-import.server'
    );
    try {
      const { imported } = await runOnboardingCatalogImport({
        profileId: creatorProfileId,
        spotifyArtistId,
        spotifyArtistUrl:
          'https://open.spotify.com/artist/' +
          encodeURIComponent(spotifyArtistId),
        userId: payload.privateUserId,
        privateMatch: true,
      });
      return {
        creatorProfileId,
        outcome: imported ? 'imported' : 'skipped',
        imported,
      };
    } catch {
      throw new SpotifyImportStillFailingError(
        'Private Spotify import still pending'
      );
    }
  }
  const [profile] = await db
    .select({
      spotifyId: creatorProfiles.spotifyId,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, creatorProfileId))
    .limit(1);
  const status = (profile?.settings as Record<string, unknown> | null)
    ?.spotifyImportStatus;

  // The artist changed, the profile is gone, or a later sync already worked:
  // the retry has nothing left to do.
  if (profile?.spotifyId !== spotifyArtistId || status === 'complete') {
    return { creatorProfileId, outcome: 'skipped', imported: 0 };
  }

  const result = await syncReleasesFromSpotify(creatorProfileId, {
    includeTracks: true,
  });
  if (deriveSpotifyImportStatus(result) === 'failed') {
    throw new SpotifyImportStillFailingError(
      `Spotify import still failing: ${result.errors.join('; ') || 'no releases returned'}`
    );
  }

  if (
    !(await setSpotifyImportStatus(
      creatorProfileId,
      'complete',
      result.total,
      spotifyArtistId
    ))
  ) {
    return { creatorProfileId, outcome: 'skipped', imported: 0 };
  }
  await runFollowUps(creatorProfileId, spotifyArtistId);
  return { creatorProfileId, outcome: 'imported', imported: result.imported };
}
