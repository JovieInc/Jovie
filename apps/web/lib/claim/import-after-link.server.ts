import 'server-only';

import { syncReleasesFromSpotify } from '@/lib/discography/spotify-import';
import { captureError } from '@/lib/error-tracking';
import { enqueueDspArtistDiscoveryJob } from '@/lib/ingestion/jobs';

const route = 'lib/claim/import-after-link.server';

/**
 * Runs once an artist's claim is approved. The link is already committed, so
 * neither step may undo it: songs can be imported again from the dashboard,
 * and the accounts search is queued with its own retries.
 */
export async function importAfterLink(
  creatorProfileId: string,
  spotifyArtistId: string
): Promise<void> {
  try {
    await syncReleasesFromSpotify(creatorProfileId, { includeTracks: true });
  } catch (error) {
    await captureError(
      'Release import after claim verification failed',
      error,
      { route }
    );
  }
  try {
    await enqueueDspArtistDiscoveryJob({ creatorProfileId, spotifyArtistId });
  } catch (error) {
    await captureError(
      'Account search after claim verification failed to queue',
      error,
      { route }
    );
  }
}
