import 'server-only';
import { db } from '@/lib/db';
import { processMusicFetchEnrichmentJob } from '@/lib/dsp-enrichment/jobs';
import { captureError, captureWarning } from '@/lib/error-tracking';
import { enqueueOpenRetryJob } from '@/lib/ingestion/jobs/open-retry-job';
import { musicfetchNetworkAllowed } from '@/lib/music-resolver/musicfetch-gate';
import { CircuitOpenError } from '@/lib/spotify/circuit-breaker';
import type { OnboardingCatalogImportInput } from './catalog-import.server';

// The breaker is process-local. Report its failure count once per opening,
// without profile identifiers. Each affected claim still needs its own job.
let warnedOpening: number | undefined;

export async function enrichClaimMusicLinks(
  input: OnboardingCatalogImportInput
) {
  if (!musicfetchNetworkAllowed()) return;
  const {
    profileId: creatorProfileId,
    spotifyArtistId,
    spotifyArtistUrl: spotifyUrl,
  } = input;
  try {
    await processMusicFetchEnrichmentJob(db, {
      creatorProfileId,
      spotifyUrl,
      dedupKey: [
        'inline_musicfetch_enrichment',
        creatorProfileId,
        spotifyArtistId,
      ].join(':'),
    });
  } catch (error) {
    if (!(error instanceof CircuitOpenError)) {
      await captureError('Onboarding MusicFetch enrichment failed', error, {
        action: 'runOnboardingCatalogImport',
        creatorProfileId,
      });
      return;
    }
    if (warnedOpening !== error.stats.lastStateChange) {
      warnedOpening = error.stats.lastStateChange;
      await captureWarning(
        'MusicFetch circuit open, deferring onboarding enrichment',
        undefined,
        {
          failureCount: error.stats.failures,
        }
      );
    }
    try {
      const job = await enqueueOpenRetryJob({
        jobType: 'musicfetch_enrichment',
        subjectId: creatorProfileId,
        payload: { creatorProfileId, spotifyArtistId, spotifyUrl },
      });
      if (!job) throw new Error('No enrichment retry job returned');
    } catch (cause) {
      await captureError('Onboarding MusicFetch retry failed', cause, {
        creatorProfileId,
      });
    }
  }
}
