import 'server-only';

import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { invalidateSocialLinksCache } from '@/lib/cache/profile';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { persistUnclaimedDestinations } from '@/lib/discography/unclaimed-artist-enrichment';
import { discoverArtistLinks } from '@/lib/dsp-enrichment/jobs/musicbrainz-artist-links';
import {
  getMusicBrainzArtist,
  lookupMusicBrainzArtistsByUrl,
} from '@/lib/dsp-enrichment/providers/musicbrainz';
import { captureError } from '@/lib/error-tracking';
import {
  enqueueOpenRetryJob,
  IngestionRetryLaterError,
} from '@/lib/ingestion/jobs/open-retry-job';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { pendingPrivateArtist } from './claim-profile-settings';

/**
 * Accounts for an artist who signed up but has not proven ownership yet.
 *
 * Their songs are private copies without track codes, so the usual search has
 * nothing to compare. This one starts from the exact Spotify ID they picked and
 * keeps only accounts that MusicBrainz and Wikidata both name. It never assigns
 * an identity, and a rejected claim removes these links with the songs
 * (`removePrivateCatalog` finds them by the artist ID saved as first source).
 */
const payloadSchema = z.object({
  creatorProfileId: z.string().uuid(),
  spotifyArtistId: z.string().min(1),
});

/** Never throws: a failed queue write must not cost the artist their songs. */
export async function queuePrivateArtistLinks(
  creatorProfileId: string,
  spotifyArtistId: string
): Promise<void> {
  try {
    await enqueueOpenRetryJob({
      jobType: 'private_artist_links',
      subjectId: creatorProfileId,
      payload: { creatorProfileId, spotifyArtistId },
    });
  } catch (error) {
    await captureError('Account search at sign-up failed to queue', error, {
      creatorProfileId,
      spotifyArtistId,
    });
  }
}

/**
 * Look right away, so the accounts are there while the artist is still setting
 * up. Best effort: the queued job above repeats whatever this could not finish.
 */
export async function findPrivateArtistLinksNow(
  creatorProfileId: string,
  spotifyArtistId: string
): Promise<void> {
  await processPrivateArtistLinksJob({
    creatorProfileId,
    spotifyArtistId,
  }).catch(() => undefined);
}

async function findVerifiedLinks(profileId: string, spotifyId: string) {
  try {
    const found = await lookupMusicBrainzArtistsByUrl(
      'https://open.spotify.com/artist/' + encodeURIComponent(spotifyId)
    );
    if (found.length !== 1) return [];
    const artist = await getMusicBrainzArtist(found[0].id, {
      waitForQuota: true,
    });
    if (!artist) return [];
    const links = await discoverArtistLinks(
      db,
      profileId,
      artist,
      spotifyId,
      true
    );
    return links.filter(link => link.verified);
  } catch (error) {
    throw new IngestionRetryLaterError(
      'Artist accounts could not be checked: ' +
        (error instanceof Error ? error.message : 'unknown error')
    );
  }
}

export async function processPrivateArtistLinksJob(rawPayload: unknown) {
  const { creatorProfileId, spotifyArtistId } = payloadSchema.parse(rawPayload);
  const readProfile = () =>
    db
      .select({ settings: creatorProfiles.settings })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, creatorProfileId))
      .limit(1);
  const stillPicked = (settings: unknown) =>
    pendingPrivateArtist(settings)?.spotifyArtistId === spotifyArtistId;

  const [before] = await readProfile();
  if (!stillPicked(before?.settings)) return { creatorProfileId, added: 0 };

  const links = await findVerifiedLinks(creatorProfileId, spotifyArtistId);
  if (!links.length) return { creatorProfileId, added: 0 };

  // The claim may have been decided during the lookup. Recheck under the lock
  // that a rejection takes, so no link lands after its cleanup.
  const saved = await withSystemIngestionSession(async tx => {
    const [profile] = await tx
      .select({
        settings: creatorProfiles.settings,
        handle: creatorProfiles.usernameNormalized,
      })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, creatorProfileId))
      .limit(1)
      .for('update');
    if (!stillPicked(profile?.settings)) return null;
    const added = await persistUnclaimedDestinations(
      tx,
      creatorProfileId,
      { destinations: links },
      'artist_discovery',
      spotifyArtistId
    );
    return { added, handle: profile.handle };
  });
  // Clear even when the sign-up run saved them first: Next.js may have refused
  // to clear a cache there, and this queued run is the one that always can.
  if (saved) await invalidateSocialLinksCache(creatorProfileId, saved.handle);
  return { creatorProfileId, added: saved?.added ?? 0 };
}
