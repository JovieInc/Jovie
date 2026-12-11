import {
  isTestProfile,
  isTestProfileCleanupProtected,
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

/**
 * Preview tracks share staging. A prior import can still own the selected
 * pool artist's catalog (work_identity_claims, artists.creator_profile_id)
 * after creator_profiles.spotify_id was released. That makes
 * resolveIngestOwnership return shared/in_flight and the import skips every
 * album with success=true (TIM-240). Release only rows whose owner matches
 * the test-profile classifier. Never touch a non-test or cleanup-protected
 * owner. Idempotent. Residue inferred, not read.
 */
export async function releaseGoldenPathImportResidue(
  sql: GoldenPathSql,
  spotifyArtistId: string
): Promise<{ claimsReleased: number; artistsUnbound: number }> {
  const claimRows = residueRows(
    await sql`
      SELECT wic.id::text AS id, u.email AS email,
             cp.username_normalized AS handle
      FROM work_identity_claims wic
      JOIN creator_profiles cp ON cp.id = wic.owner_profile_id
      JOIN users u ON u.id = cp.user_id
      WHERE lower(u.email) ~* ${TEST_PROFILE_OWNER_EMAIL_SQL_PATTERN}
        AND (
          wic.release_id IN (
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
    `[golden-path] import residue sweep artist=${spotifyArtistId} claims=${claimIds.length} artists=${artistIds.length} skippedNonTest=${claimRows.length - claimIds.length + artistRows.length - artistIds.length}`
  );
  return {
    claimsReleased: claimIds.length,
    artistsUnbound: artistIds.length,
  };
}

/**
 * Fail in seconds when a non-test owner still holds the selected artist's
 * catalog. The 180s import poll cannot succeed in that case, and the skip
 * used to look like a timeout.
 */
export async function assertNoForeignImportResidue(
  sql: GoldenPathSql,
  spotifyArtistId: string
): Promise<void> {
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
    `Golden Path import residue for Spotify artist ${spotifyArtistId} is held by ${foreign.length} non-test owner row(s). Import will skip every album as shared/owned_elsewhere instead of persisting. Residue inferred, not read.`
  );
}
