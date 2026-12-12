import { neon } from '@neondatabase/serverless';
import type { Page } from '@playwright/test';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { testAuthBypassSessionId } from '@/lib/auth/test-mode-constants';
import {
  SHARED_E2E_ARTIST_POOL,
  selectUnclaimedCertArtist,
} from '@/lib/synthetic/prodcert-artist-fixture';
import {
  assertNoForeignImportResidue,
  releaseGoldenPathImportResidue,
} from './golden-path-import-residue';

export { assertNoForeignImportResidue, releaseGoldenPathImportResidue };

/**
 * Fixture artists for the $12 claim dogfood (never real artists).
 *
 * Unclaimed, non-public profiles with synthetic 22-char Spotify ids and a
 * stored follower count. The claim entry and the onboarding connect read the
 * stored count first (lib/claim/claim-verification.server.ts lookupArtistReach),
 * so neither branch calls Spotify. Search results are served by the test
 * (page.route on /api/spotify/search), so no real artist is ever offered.
 */
export const DOGFOOD_LOW_REACH_ARTIST = {
  id: '0DogfoodLowReachFixt01',
  handle: 'dogfood-fixture-low-reach',
  name: 'Dogfood Fixture Low Reach',
  followers: 1_200,
} as const;

export const DOGFOOD_HIGH_REACH_ARTIST = {
  id: '0DogfoodHighReachFixt1',
  handle: 'dogfood-fixture-high-reach',
  name: 'Dogfood Fixture High Reach',
  followers: 75_000,
} as const;

export type DogfoodArtist =
  | typeof DOGFOOD_LOW_REACH_ARTIST
  | typeof DOGFOOD_HIGH_REACH_ARTIST;

export function dogfoodSql() {
  const url = process.env.DATABASE_URL;
  if (!url || url.includes('dummy')) {
    throw new Error('DATABASE_URL is required for the claim dogfood fixtures');
  }
  return neon(url);
}

/** Idempotent: (re)creates both fixture artists as unclaimed, unlinked rows. */
export async function seedDogfoodArtists(): Promise<void> {
  const sql = dogfoodSql();
  for (const artist of [DOGFOOD_LOW_REACH_ARTIST, DOGFOOD_HIGH_REACH_ARTIST]) {
    await sql`
      INSERT INTO creator_profiles (
        creator_type, username, username_normalized, display_name,
        spotify_id, spotify_followers, is_claimed, is_public
      ) VALUES (
        'artist', ${artist.handle}, ${artist.handle}, ${artist.name},
        ${artist.id}, ${artist.followers}, false, false
      )
      ON CONFLICT (username_normalized) WHERE username_normalized IS NOT NULL
      DO UPDATE SET
        spotify_id = EXCLUDED.spotify_id,
        spotify_followers = EXCLUDED.spotify_followers,
        display_name = EXCLUDED.display_name,
        is_claimed = false,
        user_id = NULL,
        is_public = false,
        updated_at = now()
    `;
  }
}

/** Serve fixture artists from the artist search, so no real artist appears. */
export async function routeDogfoodArtistSearch(
  page: Page,
  artists: readonly DogfoodArtist[]
): Promise<void> {
  await page.route('**/api/spotify/search**', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        artists.map(artist => ({
          id: artist.id,
          name: artist.name,
          url: `https://open.spotify.com/artist/${artist.id}`,
          followers: artist.followers,
          popularity: 1,
          isClaimed: false,
        }))
      ),
    })
  );
}

/** Read the claim-verification record on the persona's active profile. */
export async function readActiveClaimVerification(email: string): Promise<{
  profileId: string;
  spotifyId: string | null;
  record: {
    status?: string;
    paidAt?: string | null;
    decidedAt?: string | null;
    refundId?: string | null;
    acquisitionId?: string | null;
  } | null;
}> {
  const sql = dogfoodSql();
  const [row] = await sql`
    SELECT cp.id AS profile_id, cp.spotify_id,
           cp.settings -> 'claimVerification' AS record
    FROM users u
    JOIN creator_profiles cp ON cp.id = u.active_profile_id
    WHERE u.email = ${email}
    LIMIT 1
  `;
  if (!row) throw new Error(`No active profile for ${email}`);
  return {
    profileId: row.profile_id as string,
    spotifyId: (row.spotify_id as string | null) ?? null,
    record: (row.record as Record<string, string | null> | null) ?? null,
  };
}

/**
 * Stand-in for the onboarding attach step: store the `awaiting_payment`
 * request exactly as `requestClaimVerification` does for an unpaid buyer.
 * The four guarded attach points are unit-tested; the live onboarding chat
 * is not deterministic enough for a daily browser run.
 */
export async function requestDogfoodClaimVerification(
  profileId: string,
  artist: DogfoodArtist,
  acquisitionId: string
): Promise<void> {
  const sql = dogfoodSql();
  const record = {
    schema: 'jovie-claim-verification/v1',
    status: 'awaiting_payment',
    spotifyArtistId: artist.id,
    artistName: artist.name,
    reach: {
      signal: 'spotify_followers',
      value: artist.followers,
      threshold: 50_000,
    },
    requestedAt: new Date().toISOString(),
    paidAt: null,
    acquisitionId,
  };
  await sql`
    UPDATE creator_profiles
    SET settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{claimVerification}', ${JSON.stringify(record)}::jsonb),
        updated_at = now()
    WHERE id = ${profileId}
  `;
}

/** Put a decided request back to pending (so approve and reject both run). */
export async function resetDogfoodClaimToPending(
  profileId: string
): Promise<void> {
  const sql = dogfoodSql();
  await sql`
    UPDATE creator_profiles
    SET settings = jsonb_set(
          settings,
          '{claimVerification}',
          (settings -> 'claimVerification')
            - 'decidedAt' - 'decidedBy' - 'decisionReason' - 'refundId'
            || '{"status":"pending_verification"}'::jsonb
        ),
        updated_at = now()
    WHERE id = ${profileId}
  `;
}

/** Undo everything the high-reach run wrote on the persona's profile. */
export async function clearDogfoodClaim(
  profileId: string,
  artist: DogfoodArtist
): Promise<void> {
  const sql = dogfoodSql();
  await sql`
    UPDATE creator_profiles
    SET settings = coalesce(settings, '{}'::jsonb) - 'claimVerification',
        spotify_id = CASE WHEN spotify_id = ${artist.id} THEN NULL ELSE spotify_id END,
        spotify_url = CASE WHEN spotify_id = ${artist.id} THEN NULL ELSE spotify_url END,
        updated_at = now()
    WHERE id = ${profileId}
  `;
  await sql`
    DELETE FROM ovie_operating_kv
    WHERE key LIKE 'summer-card:%'
      AND value ->> 'idempotencyKey' = ${`claim-verification_${profileId}`}
  `;
}

export async function readClaimCard(
  profileId: string
): Promise<{ status?: string; title?: string } | null> {
  const sql = dogfoodSql();
  const [row] = await sql`
    SELECT value FROM ovie_operating_kv
    WHERE key LIKE 'summer-card:%'
      AND value ->> 'idempotencyKey' = ${`claim-verification_${profileId}`}
    ORDER BY updated_at DESC
    LIMIT 1
  `;
  return (
    (row?.value as { status?: string; title?: string } | undefined) ?? null
  );
}

export async function readFunnelStages(
  acquisitionId: string
): Promise<string[]> {
  const sql = dogfoodSql();
  const rows = await sql`
    SELECT stage FROM acquisition_journey_stages
    WHERE acquisition_id = ${acquisitionId}::uuid
    ORDER BY occurred_at
  `;
  return rows.map(row => row.stage as string);
}

/** Drop the synthetic journey so dogfood runs never count as real visitors. */
export async function revokeDogfoodJourney(
  acquisitionId: string
): Promise<void> {
  const sql = dogfoodSql();
  await sql`
    UPDATE acquisition_journeys
    SET consent_state = 'revoked', consent_revoked_at = now(), updated_at = now()
    WHERE id = ${acquisitionId}::uuid
  `;
}

/**
 * The isolated dogfood database can inherit an expiring grant for the admin
 * readback fixture. Give its existing role and bypass session the same
 * review window, then restore the inherited expiry when the test finishes.
 */
export async function grantDogfoodAdminStepUp(): Promise<() => Promise<void>> {
  const sql = dogfoodSql();
  const [user] = await sql`
    SELECT id FROM users
    WHERE email = ${DEFAULT_DEV_TEST_AUTH_EMAILS.admin} AND is_admin
    LIMIT 1
  `;
  if (!user) throw new Error('No admin test user for step-up');
  const userId = user.id as string;
  const sessionId = testAuthBypassSessionId(userId);
  const id = `dogfood-step-up-${userId}`;
  const [grant] = await sql`
    WITH fixture AS (
      SELECT id, admin_expires_at,
             (now() AT TIME ZONE 'UTC') + interval '10 minutes' AS deadline
      FROM users
      WHERE id = ${userId} AND is_admin
      FOR UPDATE
    ), renewal AS (
      UPDATE users AS target
      SET admin_expires_at = fixture.deadline
      FROM fixture
      WHERE target.id = fixture.id
        AND fixture.admin_expires_at < fixture.deadline
      RETURNING fixture.admin_expires_at::text AS previous_expiry,
                target.admin_expires_at::text AS renewed_expiry
    ), step_up AS (
      INSERT INTO ba_verifications (id, identifier, value, expires_at)
      SELECT ${id}, ${`admin-step-up:${sessionId}`}, 'dogfood', deadline
      FROM fixture
      ON CONFLICT (id) DO UPDATE SET expires_at = EXCLUDED.expires_at
      RETURNING id
    )
    SELECT renewal.previous_expiry, renewal.renewed_expiry
    FROM step_up LEFT JOIN renewal ON true
  `;
  if (!grant) throw new Error('Admin fixture lost its role before step-up');
  return async () => {
    await sql`
      WITH revoked AS (
        DELETE FROM ba_verifications WHERE id = ${id}
      )
      UPDATE users
      SET admin_expires_at = ${grant.previous_expiry}::timestamp
      WHERE id = ${userId} AND admin_expires_at = ${grant.renewed_expiry}::timestamp
    `;
  };
}

/**
 * Repair a persona whose stored subscription no longer exists in Stripe test
 * mode (an interrupted earlier run). Test database only.
 *
 * Also clears the derived price-lock state (price_locks, stripe_price_id):
 * since the price lock landed (JOV-INV-048), a stale lock or a stale
 * subscription price row makes every later checkout for the persona fail
 * closed, and the route's price-error mapping masks it as a 400
 * "Invalid pricing configuration" — the red JOV-8805 dogfood class of
 * 2026-11-17..19. Derived state only; the persona's profile, posts and
 * claim-verification rows are untouched.
 */
export async function resetDogfoodBilling(email: string): Promise<void> {
  const sql = dogfoodSql();
  await sql`
    UPDATE users
    SET is_pro = false, plan = 'free', stripe_subscription_id = NULL,
        stripe_price_id = NULL,
        billing_version = billing_version + 1, updated_at = now()
    WHERE email = ${email}
  `;
  await sql`
    DELETE FROM price_locks
    WHERE user_id IN (SELECT id FROM users WHERE email = ${email})
  `;
}

/* ------------------------------------------------------------------ */
/*  Golden-path fixture artist lifecycle                                */
/* ------------------------------------------------------------------ */

/**
 * Email pattern for golden-path test accounts; only their bindings are
 * ever released as stale before a real run selects its artist.
 */
export const GOLDEN_PATH_TEST_EMAIL_LIKE = 'gp-%+e2e@test.jovie.com';

/**
 * Release all creator_profiles spotify bindings owned by golden-path test
 * accounts. Database-wide, so only a run that executes the journey calls it
 * (via selectGoldenPathArtist) to clear stale runs before it claims; teardown
 * is teardownGoldenPathRun. Keeps the fixture pool clean so subsequent runs
 * never hit ownership_conflict:v1.
 */
export async function releaseGoldenPathTestBindings(
  sql: ReturnType<typeof dogfoodSql>
): Promise<void> {
  await sql`
    UPDATE creator_profiles
    SET spotify_id = NULL, spotify_url = NULL, updated_at = NOW()
    WHERE spotify_id IS NOT NULL
      AND user_id IN (
        SELECT id FROM users WHERE email LIKE ${GOLDEN_PATH_TEST_EMAIL_LIKE}
      )
  `;
}

/**
 * Teardown for one Golden Path run: release the Spotify binding of, and
 * unpublish, only the profiles of identities this run created. The per-run
 * Neon branch is shared by every CI lane that lists golden-path.spec.ts;
 * lanes that skip the journey must never release another lane's live claim.
 * Idempotent, never deletes. The broader sweep is
 * `scripts/cleanup-test-profiles.ts`.
 */
export async function teardownGoldenPathRun(
  sql: ReturnType<typeof dogfoodSql>,
  emails: readonly string[]
): Promise<void> {
  if (emails.length === 0) return;
  await sql`
    UPDATE creator_profiles
    SET spotify_id = NULL, spotify_url = NULL, is_public = false,
        updated_at = NOW()
    WHERE user_id IN (SELECT id FROM users WHERE email = ANY(${emails}))
  `;
}

/**
 * Release any stale golden-path bindings then select the first artist from
 * SHARED_E2E_ARTIST_POOL whose Spotify id has no bound creator_profiles row.
 */
export async function selectGoldenPathArtist(
  sql: ReturnType<typeof dogfoodSql>,
  track: 'paid' | 'controls' | null = null
): Promise<{ id: string; name: string; url: string }> {
  if (!track) await releaseGoldenPathTestBindings(sql);
  // Preview jobs share the database. Disjoint candidates and per-actor
  // teardown keep one track from releasing or racing the other's claim.
  const pool = track
    ? SHARED_E2E_ARTIST_POOL.filter(
        (_, index) => index % 2 === (track === 'paid' ? 0 : 1)
      )
    : SHARED_E2E_ARTIST_POOL;
  const artist = await selectUnclaimedCertArtist(pool, async spotifyId => {
    const rows =
      await sql`SELECT 1 FROM creator_profiles WHERE spotify_id = ${spotifyId} LIMIT 1`;
    return rows.length > 0;
  });
  if (track) {
    await releaseGoldenPathImportResidue(sql, artist.spotifyId);
    await assertNoForeignImportResidue(sql, artist.spotifyId);
  }
  return { id: artist.spotifyId, name: artist.name, url: artist.url };
}
