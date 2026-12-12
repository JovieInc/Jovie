import { and, sql as drizzleSql, eq, inArray, isNull } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  workAccessGrants,
  workIdentityClaims,
} from '@/lib/db/schema/work-access';
import {
  isTestProfile,
  isTestProfileCleanupProtected,
} from '@/lib/profile/test-profile-policy';
import { SHARED_E2E_ARTIST_POOL } from '@/lib/synthetic/prodcert-artist-fixture';
import { TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN } from '@/lib/utils/email';

type Environment = Record<string, string | undefined>;
export class GoldenPathFixtureTargetError extends Error {}
export interface GoldenPathFixtureDb {
  atomic<T>(operation: (tx: DbOrTransaction) => Promise<T>): Promise<T>;
}

/** Only the connection receipt from this job's branch creator authorizes reset. */
export function validateGoldenPathFixtureConnection(
  env: Environment,
  connection: Record<string, unknown>
) {
  const branchName = `golden-path-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;
  if (
    env.CI !== 'true' ||
    env.NODE_ENV !== 'test' ||
    env.VERCEL_ENV === 'production' ||
    !/^\d+$/.test(env.GITHUB_RUN_ID ?? '') ||
    !/^\d+$/.test(env.GITHUB_RUN_ATTEMPT ?? '') ||
    !/^br-[a-z0-9-]+$/.test(env.GOLDEN_PATH_NEON_BRANCH_ID ?? '') ||
    connection.branch_id !== env.GOLDEN_PATH_NEON_BRANCH_ID ||
    connection.branch_name !== branchName
  ) {
    throw new GoldenPathFixtureTargetError(
      'Golden Path fixture reset requires this workflow attempt’s ephemeral branch'
    );
  }

  // resolve-neon-database-url may fill credentials from stable secrets. The
  // database and endpoint must still be those returned by branch creation.
  const target = (value: unknown) => {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value);
      if (!['postgres:', 'postgresql:'].includes(url.protocol)) return null;
      return `${url.host}${url.pathname}`;
    } catch {
      return null;
    }
  };
  const database = target(env.DATABASE_URL);
  if (
    !database ||
    ![connection.db_url, connection.db_url_pooled].some(
      value => target(value) === database
    )
  ) {
    throw new GoldenPathFixtureTargetError(
      'Golden Path fixture reset database differs from its branch connection receipt'
    );
  }
  return { branchId: env.GOLDEN_PATH_NEON_BRANCH_ID, branchName };
}

/**
 * JOV-7192: a copied parent retains old test catalogs after their artist binding
 * was released. Shared-work dedup correctly finds those rows, so a fresh claim
 * cannot import its own catalog. Retire only those copied fixture works before
 * the journey starts; production dedup and the real import assertion stay intact.
 */
export async function prepareGoldenPathCatalogFixture(
  db: GoldenPathFixtureDb,
  env: Environment,
  connection: Record<string, unknown>,
  now = new Date()
) {
  const target = validateGoldenPathFixtureConnection(env, connection);
  return db.atomic(async tx => {
    const selectedArtist = drizzleSql<string>`${creatorProfiles.settings} #>> '{onboarding,selectedSpotifyArtistId}'`;
    const candidates = await tx
      .select({
        id: creatorProfiles.id,
        handle: creatorProfiles.usernameNormalized,
        ownerEmail: users.email,
      })
      .from(creatorProfiles)
      .innerJoin(users, eq(creatorProfiles.userId, users.id))
      .where(
        and(
          eq(creatorProfiles.isPublic, false),
          isNull(creatorProfiles.spotifyId),
          inArray(
            selectedArtist,
            SHARED_E2E_ARTIST_POOL.map(artist => artist.spotifyId)
          ),
          drizzleSql`lower(${users.email}) ~* ${TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN}`
        )
      )
      .for('update');
    // The SQL regex is only a prefilter. Canonical exact exemptions and the JS
    // email classifier own fixture eligibility, including legacy +clerk_test.
    const profileIds = candidates
      .filter(
        profile =>
          isTestProfile(profile) && !isTestProfileCleanupProtected(profile)
      )
      .map(profile => profile.id);
    const empty = {
      ...target,
      fixtureProfiles: profileIds.length,
      archivedReleases: 0,
      releasedIdentityClaims: 0,
      removedAccessGrants: 0,
    };
    if (profileIds.length === 0) return empty;

    const releases = await tx
      .select({ id: discogReleases.id })
      .from(discogReleases)
      .innerJoin(
        creatorProfiles,
        eq(discogReleases.creatorProfileId, creatorProfiles.id)
      )
      .where(
        and(
          inArray(discogReleases.creatorProfileId, profileIds),
          eq(discogReleases.sourceType, 'ingested'),
          drizzleSql`${discogReleases.metadata} -> 'spotifyArtists' @> jsonb_build_array(jsonb_build_object('id', ${selectedArtist}))`
        )
      )
      .for('update');
    const releaseIds = releases.map(release => release.id);
    if (releaseIds.length === 0) return empty;

    // Bound claims outlive a soft-deleted release. Release them in the same
    // transaction as the tombstones, or the next import still sees "shared".
    const grants = await tx
      .delete(workAccessGrants)
      .where(inArray(workAccessGrants.releaseId, releaseIds))
      .returning({ id: workAccessGrants.id });
    const claims = await tx
      .delete(workIdentityClaims)
      .where(
        and(
          inArray(workIdentityClaims.ownerProfileId, profileIds),
          inArray(workIdentityClaims.releaseId, releaseIds)
        )
      )
      .returning({ id: workIdentityClaims.id });
    const archived = await tx
      .update(discogReleases)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          inArray(discogReleases.id, releaseIds),
          isNull(discogReleases.deletedAt)
        )
      )
      .returning({ id: discogReleases.id });

    return {
      ...empty,
      archivedReleases: archived.length,
      releasedIdentityClaims: claims.length,
      removedAccessGrants: grants.length,
    };
  });
}
