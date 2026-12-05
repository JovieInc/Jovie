import 'server-only';

import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { db } from '@/lib/db';
import {
  artists,
  discogReleases,
  releaseArtists,
} from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureWarning } from '@/lib/error-tracking';
import { publicReleaseEligibilitySqlPredicate } from '@/lib/profile/public-release-eligibility';
import { getSpotifyArtistsBatch } from '@/lib/spotify';
import { PUBLIC_ARTIST_COLLABORATOR_ROLES } from './artist-credit-policy';
import type { CreditedArtistCandidate } from './collaborator-profile-plan';
import {
  type CandidateOutcome,
  reconcileCandidate,
  runIdentityDiscovery,
  type UnclaimedArtistProfileEnsureResult,
} from './collaborator-profile-reconciliation';

/**
 * Ensure one exact structured-credit entity has a public, claim-safe profile.
 *
 * The public `/artists/:artistId` route uses this bounded path when an older
 * catalog was rendered before the importer/backfill could materialize the
 * profile. Eligibility is still derived from a public release-credit edge;
 * arbitrary registry rows and name-only identities are never promoted.
 */
export async function ensureUnclaimedArtistProfileForEntity(
  artistId: string
): Promise<UnclaimedArtistProfileEnsureResult> {
  const [candidate] = await db
    .select({
      artistId: artists.id,
      name: artists.name,
      spotifyId: artists.spotifyId,
      imageUrl: artists.imageUrl,
      musicbrainzId: artists.musicbrainzId,
      creatorProfileId: artists.creatorProfileId,
    })
    .from(releaseArtists)
    .innerJoin(discogReleases, eq(releaseArtists.releaseId, discogReleases.id))
    .innerJoin(artists, eq(releaseArtists.artistId, artists.id))
    .innerJoin(
      creatorProfiles,
      eq(discogReleases.creatorProfileId, creatorProfiles.id)
    )
    .where(
      and(
        eq(artists.id, artistId),
        isNull(artists.creatorProfileId),
        isNotNull(artists.spotifyId),
        eq(creatorProfiles.isPublic, true),
        inArray(releaseArtists.role, PUBLIC_ARTIST_COLLABORATOR_ROLES),
        publicReleaseEligibilitySqlPredicate()
      )
    )
    .limit(1);

  if (!candidate?.spotifyId || candidate.creatorProfileId) {
    return { status: 'unavailable', handle: null };
  }

  return ensureProfileForExactSpotifyCandidate(
    {
      artistId: candidate.artistId,
      name: candidate.name,
      spotifyId: candidate.spotifyId,
      imageUrl: candidate.imageUrl,
      musicbrainzId: candidate.musicbrainzId,
    },
    'public_artist_entity_route'
  );
}

/**
 * Ensure a public, claim-safe profile for an artist credited on a free Jovie
 * link (`/l/{code}`, JOV-16580).
 *
 * The caller supplies the evidence: the registry row was found or created
 * from the exact Spotify artist ID that Spotify returns for the link's
 * recording. A name never reaches this path. Existing profiles with the same
 * Spotify ID are reused, claimed ones included; duplicates and handle
 * collisions fail closed exactly like collaborator credits.
 */
export async function ensureUnclaimedArtistProfileForSmartLinkCredit(
  artistId: string
): Promise<UnclaimedArtistProfileEnsureResult> {
  const [candidate] = await db
    .select({
      artistId: artists.id,
      name: artists.name,
      spotifyId: artists.spotifyId,
      imageUrl: artists.imageUrl,
      musicbrainzId: artists.musicbrainzId,
      creatorProfileId: artists.creatorProfileId,
    })
    .from(artists)
    .where(and(eq(artists.id, artistId), isNotNull(artists.spotifyId)))
    .limit(1);

  if (!candidate?.spotifyId) {
    return { status: 'unavailable', handle: null };
  }

  if (candidate.creatorProfileId) {
    const [bound] = await db
      .select({ usernameNormalized: creatorProfiles.usernameNormalized })
      .from(creatorProfiles)
      .where(
        and(
          eq(creatorProfiles.id, candidate.creatorProfileId),
          eq(creatorProfiles.isPublic, true)
        )
      )
      .limit(1);
    return bound?.usernameNormalized
      ? { status: 'reused', handle: bound.usernameNormalized }
      : { status: 'unavailable', handle: null };
  }

  return ensureProfileForExactSpotifyCandidate(
    {
      artistId: candidate.artistId,
      name: candidate.name,
      spotifyId: candidate.spotifyId,
      imageUrl: candidate.imageUrl,
      musicbrainzId: candidate.musicbrainzId,
    },
    'smart_link_artist_credit'
  );
}

async function ensureProfileForExactSpotifyCandidate(
  candidate: CreditedArtistCandidate,
  source: 'public_artist_entity_route' | 'smart_link_artist_credit'
): Promise<UnclaimedArtistProfileEnsureResult> {
  const artistId = candidate.artistId;
  const [spotifyArtist] = await getSpotifyArtistsBatch([candidate.spotifyId]);
  const discovery = await runIdentityDiscovery({
    spotifyId: candidate.spotifyId,
    musicbrainzId: candidate.musicbrainzId,
  });
  let outcome: CandidateOutcome;
  try {
    outcome = await reconcileCandidate(candidate, spotifyArtist, discovery);
  } catch (error) {
    await captureWarning(
      'Structured artist entity profile ensure failed closed',
      error,
      { source, artistId }
    );
    return { status: 'conflicted', handle: null };
  }

  if (outcome.status === 'conflicted') {
    return { status: 'conflicted', handle: outcome.handle ?? null };
  }

  const [resolved] = await db
    .select({ usernameNormalized: creatorProfiles.usernameNormalized })
    .from(artists)
    .innerJoin(
      creatorProfiles,
      eq(artists.creatorProfileId, creatorProfiles.id)
    )
    .where(and(eq(artists.id, artistId), eq(creatorProfiles.isPublic, true)))
    .limit(1);

  if (!resolved?.usernameNormalized) {
    return { status: 'unavailable', handle: null };
  }

  await invalidateProfileCache(resolved.usernameNormalized).catch(() => {
    // The route still has a committed identity binding; cache refresh is
    // best-effort when this helper runs outside a Next request context.
  });

  return {
    status: outcome.status,
    handle: resolved.usernameNormalized,
  };
}
