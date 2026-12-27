import 'server-only';

import { and, desc, sql as drizzleSql, eq, ne } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';

/**
 * Serialize creator-profile decisions for one Spotify artist identity.
 *
 * This lock is the only guard: there is NO unique index on
 * creator_profiles.spotify_id (the `creator_profiles_spotify_id_unique`
 * catches never fire; only artists.spotify_id is unique). A write that sets
 * spotify_id without taking this lock and rechecking inside the same
 * transaction can create a second profile for one artist. Writers outside the
 * lock are tracked as debt JOV-17616, modelled in
 * scripts/formal/models/profile-claim.tla.ts (SCENARIO "spotify").
 */
export async function lockSpotifyProfileIdentity(
  tx: DbOrTransaction,
  spotifyArtistId: string
): Promise<void> {
  await tx.execute(
    drizzleSql`SELECT pg_advisory_xact_lock(hashtext('jovie:creator-profile-spotify'), hashtext(${spotifyArtistId}))`
  );
}

export class SpotifyProfileIdentityConflictError extends Error {
  readonly errorCode = 'SPOTIFY_IDENTITY_CONFLICT';
  readonly status = 409;

  constructor() {
    super(
      'This Spotify artist already has a Jovie profile. Sign in with the original account or use the verified profile claim flow. Choosing another handle will not resolve this conflict.'
    );
    this.name = 'SpotifyProfileIdentityConflictError';
  }
}

// Still a conflict for every identity writer. Onboarding can instead enter
// the proof flow, after locking and re-reading this one candidate.
export class PrebuiltArtistError extends SpotifyProfileIdentityConflictError {
  constructor(readonly profileId: string) {
    super();
  }
}

function isPrebuilt(
  rows: { userId: string | null; isClaimed: boolean | null }[]
) {
  return (
    rows.length === 1 && rows[0].userId === null && rows[0].isClaimed === false
  );
}

/** Caller must hold a transaction through the guarded write. Never adopt a conflict. */
export async function assertSpotifyProfileIdentityAvailable(
  tx: DbOrTransaction,
  spotifyArtistId: string,
  currentProfileId: string | null
): Promise<void> {
  await lockSpotifyProfileIdentity(tx, spotifyArtistId);
  const matches = await tx
    .select({
      id: creatorProfiles.id,
      userId: creatorProfiles.userId,
      isClaimed: creatorProfiles.isClaimed,
    })
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.spotifyId, spotifyArtistId),
        currentProfileId ? ne(creatorProfiles.id, currentProfileId) : undefined
      )
    )
    .limit(2);
  if (isPrebuilt(matches)) throw new PrebuiltArtistError(matches[0].id);
  if (matches.length) throw new SpotifyProfileIdentityConflictError();
}

export type SpotifyProfileIdentityConflict =
  | 'unclaimed'
  | 'account_has_different_artist'
  | 'artist_already_has_profile';

/** Read-only mirror of materialization admission; matching an artist grants no ownership. */
export async function getSpotifyProfileIdentityConflict(
  tx: DbOrTransaction,
  spotifyArtistId: string,
  verifiedAppUserId: string | null
): Promise<SpotifyProfileIdentityConflict | null> {
  // Use the same preferred profile as claim-profile.ts. An account cannot
  // replace its bound artist or silently adopt another exact-ID row.
  const [existingProfile] = verifiedAppUserId
    ? await tx
        .select({
          id: creatorProfiles.id,
          spotifyId: creatorProfiles.spotifyId,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.userId, verifiedAppUserId))
        .orderBy(
          desc(creatorProfiles.isClaimed),
          desc(creatorProfiles.onboardingCompletedAt),
          desc(creatorProfiles.updatedAt)
        )
        .limit(1)
    : [];
  if (
    existingProfile?.spotifyId &&
    existingProfile.spotifyId !== spotifyArtistId
  ) {
    return 'account_has_different_artist';
  }
  const matches = await tx
    .select({
      id: creatorProfiles.id,
      userId: creatorProfiles.userId,
      isClaimed: creatorProfiles.isClaimed,
    })
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.spotifyId, spotifyArtistId),
        existingProfile ? ne(creatorProfiles.id, existingProfile.id) : undefined
      )
    )
    .limit(2);
  if (isPrebuilt(matches)) return 'unclaimed';
  return matches.length ? 'artist_already_has_profile' : null;
}
