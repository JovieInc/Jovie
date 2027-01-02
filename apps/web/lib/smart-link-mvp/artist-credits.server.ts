import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';
import { after } from 'next/server';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import { db } from '@/lib/db';
import { artists } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  type SmartLinkArtistCreditRow,
  smartLinks,
} from '@/lib/db/schema/smart-links';
import { findOrCreateArtist } from '@/lib/discography/artist-queries/artist-crud';
import { ensureUnclaimedArtistProfileForSmartLinkCredit } from '@/lib/discography/exact-artist-profile-ensure';
import { lookupSpotifyByIsrc } from '@/lib/discography/provider-links';
import { captureWarning } from '@/lib/error-tracking';
import { isPublicProfileIndexable } from '@/lib/profile/public-profile-indexing-policy';
import {
  getSpotifyAlbums,
  getSpotifyArtistsBatch,
  getSpotifyTracks,
} from '@/lib/spotify';
import { verifiedSpotifyArtistIdFromRecord } from '@/lib/works/collaboration-policy';
import {
  normalizeArtistCredits,
  type SpotifyEntityRef,
  spotifyEntityForLink,
} from './artist-credits';

/** A public Jovie profile for one credited artist. */
export interface CreditProfile {
  readonly profileId: string;
  readonly handle: string;
  readonly isClaimed: boolean;
  readonly verified: boolean;
}

/**
 * Exact artist credits for a link's recording, release or artist, from the
 * Spotify Web API (no scraping). `null` means Spotify did not answer, so the
 * caller retries later. `[]` means the link has no Spotify recording.
 */
export async function readSpotifyArtistCredits(link: {
  readonly providers: ReadonlyArray<{
    readonly key: string;
    readonly url: string;
  }>;
  readonly isrc: string | null;
}): Promise<SmartLinkArtistCreditRow[] | null> {
  let ref: SpotifyEntityRef | null = spotifyEntityForLink(link.providers);
  if (!ref && link.isrc) {
    const match = await lookupSpotifyByIsrc(link.isrc);
    if (match?.trackId) ref = { type: 'track', id: match.trackId };
  }
  if (!ref) return [];

  if (ref.type === 'track') {
    const [track] = await getSpotifyTracks([ref.id]);
    return track ? normalizeArtistCredits(track.artists ?? []) : null;
  }
  if (ref.type === 'album') {
    const [album] = await getSpotifyAlbums([ref.id]);
    return album ? normalizeArtistCredits(album.artists ?? []) : null;
  }
  const [artist] = await getSpotifyArtistsBatch([ref.id]);
  return artist ? normalizeArtistCredits([artist]) : null;
}

/**
 * Fill a link's artist credits. It never puts up an artist profile: a link
 * stands alone until the artist asks to claim (`claimCreditedArtistProfile`).
 *
 * Runs after the response (link create and link view). Every failure is
 * reported and leaves the link retryable; nothing here can break the page.
 */
export async function materializeSmartLinkArtistCredits(
  code: string
): Promise<void> {
  try {
    const [row] = await db
      .select({
        providers: smartLinks.providers,
        isrc: smartLinks.isrc,
        artistCredits: smartLinks.artistCredits,
      })
      .from(smartLinks)
      .where(eq(smartLinks.code, code))
      .limit(1);
    if (!row) return;

    let credits = row.artistCredits;
    if (!credits || credits.length === 0) {
      credits = await readSpotifyArtistCredits(row);
    }
    const lookupFailed = credits === null;
    await db
      .update(smartLinks)
      .set({
        artistCredits: credits ?? row.artistCredits ?? [],
        artistCreditsCheckedAt: new Date(),
      })
      .where(eq(smartLinks.code, code));

    if (lookupFailed) {
      await captureWarning('Smart link artist credit lookup failed', null, {
        route: '/l/[code]',
        smartLinkCode: code,
      });
    }
  } catch (error) {
    await captureWarning('Smart link artist credits failed', error, {
      route: '/l/[code]',
      smartLinkCode: code,
    });
  }
}

/**
 * The public profile a credited artist claims, made the moment they press
 * Claim. Returns its handle, or null when it cannot be set up safely; every
 * failure is reported.
 */
export async function claimCreditedArtistProfile(
  code: string,
  credit: SmartLinkArtistCreditRow
): Promise<string | null> {
  try {
    const registry = await findOrCreateArtist({
      name: credit.name,
      spotifyId: credit.spotifyId,
      isAutoCreated: true,
    });
    const result = await ensureUnclaimedArtistProfileForSmartLinkCredit(
      registry.id
    );
    if (result.status === 'conflicted' || result.status === 'unavailable') {
      await captureWarning('Smart link artist profile not ensured', null, {
        route: '/l/[code]',
        smartLinkCode: code,
        spotifyId: credit.spotifyId,
        status: result.status,
      });
      return null;
    }
    return result.handle;
  } catch (error) {
    await captureWarning('Smart link artist profile ensure failed', error, {
      route: '/l/[code]',
      smartLinkCode: code,
      spotifyId: credit.spotifyId,
    });
    return null;
  }
}

/**
 * Run {@link materializeSmartLinkArtistCredits} after the response, so a link
 * page or a create never waits on Spotify.
 */
export function scheduleSmartLinkArtistCredits(code: string): void {
  after(() => materializeSmartLinkArtistCredits(code));
}

/**
 * Public profiles for credited Spotify artist IDs. The registry binding wins;
 * a profile that carries the Spotify ID itself (an onboarded artist) counts
 * too. Private, test and synthetic profiles are never linked.
 */
export async function loadCreditProfiles(
  spotifyIds: readonly string[]
): Promise<Map<string, CreditProfile>> {
  const profiles = new Map<string, CreditProfile>();
  if (spotifyIds.length === 0) return profiles;
  const ids = [...spotifyIds];

  const [bound, direct] = await Promise.all([
    db
      .select({
        spotifyId: artists.spotifyId,
        profileId: creatorProfiles.id,
        handle: creatorProfiles.usernameNormalized,
        displayName: creatorProfiles.displayName,
        isClaimed: creatorProfiles.isClaimed,
        settings: creatorProfiles.settings,
      })
      .from(artists)
      .innerJoin(
        creatorProfiles,
        eq(artists.creatorProfileId, creatorProfiles.id)
      )
      .where(
        and(inArray(artists.spotifyId, ids), eq(creatorProfiles.isPublic, true))
      ),
    db
      .select({
        spotifyId: creatorProfiles.spotifyId,
        profileId: creatorProfiles.id,
        handle: creatorProfiles.usernameNormalized,
        displayName: creatorProfiles.displayName,
        isClaimed: creatorProfiles.isClaimed,
        settings: creatorProfiles.settings,
      })
      .from(creatorProfiles)
      .where(
        and(
          inArray(creatorProfiles.spotifyId, ids),
          eq(creatorProfiles.isPublic, true)
        )
      )
      .limit(ids.length * 2),
  ]);

  const directCounts = new Map<string, number>();
  for (const row of direct) {
    if (row.spotifyId) {
      directCounts.set(
        row.spotifyId,
        (directCounts.get(row.spotifyId) ?? 0) + 1
      );
    }
  }

  for (const row of [...bound, ...direct]) {
    if (!row.spotifyId || !row.handle || profiles.has(row.spotifyId)) continue;
    // Two profiles with one Spotify ID is a data conflict: link neither.
    if (
      !bound.some(b => b.spotifyId === row.spotifyId) &&
      (directCounts.get(row.spotifyId) ?? 0) > 1
    ) {
      continue;
    }
    if (!isPublicProfileIndexable(row.handle, row.displayName)) continue;
    profiles.set(row.spotifyId, {
      profileId: row.profileId,
      handle: row.handle,
      isClaimed: row.isClaimed === true,
      verified:
        verifiedSpotifyArtistIdFromRecord(
          readClaimVerification(row.settings)
        ) === row.spotifyId,
    });
  }
  return profiles;
}
