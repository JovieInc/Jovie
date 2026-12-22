import {
  isTestProfile,
  isTestProfileCleanupProtected,
  TEST_PROFILE_DIRECT_URL_EXEMPT_HANDLES,
  TEST_PROFILE_DIRECT_URL_EXEMPT_OWNER_EMAILS,
} from '@/lib/profile/test-profile-policy';
import { TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN } from '@/lib/utils/email';

export type GoldenPathSql = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<unknown>;

type ResidueOwnerRow = {
  id?: string;
  email?: string | null;
  handle?: string | null;
  live?: boolean;
};

function residueRows(result: unknown): ResidueOwnerRow[] {
  return Array.isArray(result) ? (result as ResidueOwnerRow[]) : [];
}

function releasableTestOwners(rows: readonly ResidueOwnerRow[]): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    const email = row.email ?? null;
    if (!isTestProfile({ ownerEmail: email })) continue;
    if (
      isTestProfileCleanupProtected({
        handle: row.handle ?? null,
        ownerEmail: email,
      })
    ) {
      continue;
    }
    if (row.id) ids.push(String(row.id));
  }
  return ids;
}

async function findCatalogReleaseResidue(
  sql: GoldenPathSql,
  spotifyArtistId: string,
  currentProfileId: string | null = null
): Promise<ResidueOwnerRow[]> {
  return residueRows(
    await sql`
    WITH catalog AS (
      SELECT DISTINCT NULLIF(btrim(r.metadata->>'spotifyId'), '') AS album_id,
             NULLIF(regexp_replace(regexp_replace(r.upc, '[^0-9]', '', 'g'),
                                   '^0+(?=[0-9]{12,}$)', ''), '') AS upc
      FROM discog_releases r
      JOIN release_artists ra ON ra.release_id = r.id
      JOIN artists a ON a.id = ra.artist_id
      WHERE a.spotify_id = ${spotifyArtistId}
    ), upcs AS (
      SELECT upc FROM catalog WHERE upc IS NOT NULL
      UNION
      SELECT lpad(ltrim(upc, '0'), greatest(length(ltrim(upc, '0')), digits), '0')
      FROM catalog CROSS JOIN (VALUES (12), (13), (14)) AS forms(digits)
      WHERE upc IS NOT NULL
    )
    SELECT r.id::text AS id, r.deleted_at IS NULL AS live,
           u.email, cp.username_normalized AS handle
    FROM discog_releases r
    JOIN creator_profiles cp ON cp.id = r.creator_profile_id
    LEFT JOIN users u ON u.id = cp.user_id
    WHERE r.creator_profile_id IS DISTINCT FROM ${currentProfileId}::uuid
      AND (r.metadata->>'spotifyId' IN (SELECT album_id FROM catalog)
           OR r.upc IN (SELECT upc FROM upcs))
  `
  );
}

/**
 * The importer can rebuild swept claims from live legacy releases with the
 * same Spotify album ID or one of upcStoredForms' UPC spellings. Use the pool
 * artist's linked catalog (including archived anchors) to identify those
 * releases even when the conflicting rows have no artist credit.
 */
export async function releaseGoldenPathImportResidue(
  sql: GoldenPathSql,
  spotifyArtistId: string
): Promise<{
  claimsReleased: number;
  artistsUnbound: number;
  releasesSoftDeleted: number;
}> {
  const releases = await findCatalogReleaseResidue(sql, spotifyArtistId);
  const liveIds = releasableTestOwners(releases.filter(row => row.live));
  const softDeleted =
    liveIds.length === 0
      ? []
      : residueRows(
          await sql`
          UPDATE discog_releases r
          SET deleted_at = NOW(), updated_at = NOW()
          FROM creator_profiles cp JOIN users u ON u.id = cp.user_id
          WHERE r.id = ANY(${liveIds}::uuid[])
            AND r.deleted_at IS NULL
            AND cp.id = r.creator_profile_id
            AND lower(btrim(u.email)) ~* ${TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN}
            AND lower(btrim(u.email)) <> ALL(${TEST_PROFILE_DIRECT_URL_EXEMPT_OWNER_EMAILS}::text[])
            AND lower(btrim(cp.username_normalized)) <> ALL(${TEST_PROFILE_DIRECT_URL_EXEMPT_HANDLES}::text[])
          RETURNING r.id::text AS id
        `
        );
  const releaseIds = releasableTestOwners(releases);
  const claimRows = residueRows(
    await sql`
      SELECT wic.id::text AS id, u.email AS email,
             cp.username_normalized AS handle
      FROM work_identity_claims wic
      JOIN creator_profiles cp ON cp.id = wic.owner_profile_id
      JOIN users u ON u.id = cp.user_id
      WHERE lower(u.email) ~* ${TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN}
        AND (
          wic.release_id = ANY(${releaseIds}::uuid[])
          OR wic.release_id IN (
            SELECT r.id
            FROM discog_releases r
            JOIN release_artists ra ON ra.release_id = r.id
            JOIN artists a ON a.id = ra.artist_id
            WHERE a.spotify_id = ${spotifyArtistId}
          )
          OR (
            wic.kind = 'spotify_album'
            AND wic.value IN (
              SELECT r.metadata->>'spotifyId'
              FROM discog_releases r
              JOIN release_artists ra ON ra.release_id = r.id
              JOIN artists a ON a.id = ra.artist_id
              WHERE a.spotify_id = ${spotifyArtistId}
                AND r.metadata->>'spotifyId' IS NOT NULL
            )
          )
        )
    `
  );
  const claimIds = releasableTestOwners(claimRows);
  if (claimIds.length > 0) {
    await sql`
      DELETE FROM work_identity_claims
      WHERE id = ANY(${claimIds}::uuid[])
    `;
  }

  const artistRows = residueRows(
    await sql`
      SELECT a.id::text AS id, u.email AS email,
             cp.username_normalized AS handle
      FROM artists a
      JOIN creator_profiles cp ON cp.id = a.creator_profile_id
      JOIN users u ON u.id = cp.user_id
      WHERE a.spotify_id = ${spotifyArtistId}
        AND lower(u.email) ~* ${TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN}
    `
  );
  const artistIds = releasableTestOwners(artistRows);
  if (artistIds.length > 0) {
    await sql`
      UPDATE artists
      SET creator_profile_id = NULL, updated_at = NOW()
      WHERE id = ANY(${artistIds}::uuid[])
    `;
  }

  console.log(
    `[golden-path] import residue sweep artist=${spotifyArtistId} releases=${softDeleted.length} claims=${claimIds.length} artists=${artistIds.length} skippedNonTest=${claimRows.length - claimIds.length + artistRows.length - artistIds.length}`
  );
  return {
    claimsReleased: claimIds.length,
    artistsUnbound: artistIds.length,
    releasesSoftDeleted: softDeleted.length,
  };
}

/**
 * Report residue before the import poll without disclosing other profiles.
 */
export async function assertNoForeignImportResidue(
  sql: GoldenPathSql,
  spotifyArtistId: string,
  currentProfileId: string | null = null
): Promise<void> {
  const live = (
    await findCatalogReleaseResidue(sql, spotifyArtistId, currentProfileId)
  ).filter(row => row.live);
  if (live.length > 0) {
    throw new Error(
      `Golden Path import blocked by ${live.length} live release(s) matching the fixture's Spotify album IDs or UPCs on other profiles.`
    );
  }
  const rows = residueRows(
    await sql`
      SELECT u.email AS email, 'work_identity_claim' AS kind
      FROM work_identity_claims wic
      JOIN creator_profiles cp ON cp.id = wic.owner_profile_id
      JOIN users u ON u.id = cp.user_id
      WHERE wic.release_id IN (
          SELECT r.id
          FROM discog_releases r
          JOIN release_artists ra ON ra.release_id = r.id
          JOIN artists a ON a.id = ra.artist_id
          WHERE a.spotify_id = ${spotifyArtistId}
        )
        OR (
          wic.kind = 'spotify_album'
          AND wic.value IN (
            SELECT r.metadata->>'spotifyId'
            FROM discog_releases r
            JOIN release_artists ra ON ra.release_id = r.id
            JOIN artists a ON a.id = ra.artist_id
            WHERE a.spotify_id = ${spotifyArtistId}
              AND r.metadata->>'spotifyId' IS NOT NULL
          )
        )
      UNION ALL
      SELECT u.email AS email, 'artist_binding' AS kind
      FROM artists a
      JOIN creator_profiles cp ON cp.id = a.creator_profile_id
      JOIN users u ON u.id = cp.user_id
      WHERE a.spotify_id = ${spotifyArtistId}
    `
  );
  const foreign = rows.filter(
    row => !isTestProfile({ ownerEmail: row.email ?? null })
  );
  if (foreign.length === 0) return;
  throw new Error(
    `Golden Path import residue for Spotify artist ${spotifyArtistId} is held by ${foreign.length} non-test owner row(s).`
  );
}
