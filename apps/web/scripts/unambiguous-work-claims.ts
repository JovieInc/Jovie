import { sql as drizzleSql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const dialect = new PgDialect();

/** Build a read-only report by default. Apply adds the insert to the same
 * statement so the candidate selection and insert share a database snapshot.
 */
export function unambiguousWorkClaimsStatement(
  apply: boolean,
  profileId: string | null
) {
  const insert = apply
    ? drizzleSql`, inserted AS (
  INSERT INTO work_identity_claims (kind, value, owner_profile_id, release_id, bound_at)
  SELECT kind, value, owner_profile_id, release_id, now()
  FROM candidates
  ORDER BY kind, value
  ON CONFLICT (kind, value) DO NOTHING
  RETURNING id
)`
    : drizzleSql.empty();
  const insertedCount = apply
    ? drizzleSql`(SELECT count(*)::int FROM inserted)`
    : drizzleSql`0`;

  return dialect.sqlToQuery(drizzleSql`-- Match the legacy claim lookup's identity sources. Normalize UPCs to the
-- same keys as normalizeWorkIdentities before looking for duplicate releases.
WITH identities AS (
  SELECT r.id AS release_id, r.creator_profile_id AS owner_profile_id,
         identity.kind, identity.value
  FROM discog_releases r
  CROSS JOIN LATERAL (VALUES
    ('upc', regexp_replace(regexp_replace(r.upc, '[^0-9]+', '', 'g'), '^0+(?=[0-9]{12,})', '')),
    ('spotify_album', regexp_replace(r.metadata ->> 'spotifyId', '^[[:space:]]+|[[:space:]]+$', '', 'g')),
    ('apple_music_album', regexp_replace(r.metadata ->> 'appleMusicAlbumId', '^[[:space:]]+|[[:space:]]+$', '', 'g'))
  ) AS identity(kind, value)
  WHERE r.deleted_at IS NULL AND identity.value <> ''
),
shared_identities AS (
  SELECT kind, value
  FROM identities
  GROUP BY kind, value
  HAVING count(*) > 1
),
duplicate_releases AS (
  SELECT DISTINCT i.release_id
  FROM identities i
  JOIN shared_identities s USING (kind, value)
),
-- Leave every identity on a duplicate release for the merge job, including
-- aliases which occur on only one copy. Scope only after checking all releases.
scoped AS (
  SELECT *
  FROM identities
  WHERE ${profileId}::uuid IS NULL OR owner_profile_id = ${profileId}::uuid
),
existing_conflicts AS (
  SELECT DISTINCT s.release_id
  FROM scoped s
  JOIN work_identity_claims c USING (kind, value)
  WHERE c.release_id IS DISTINCT FROM s.release_id
    OR c.owner_profile_id <> s.owner_profile_id
),
candidates AS (
  SELECT s.*
  FROM scoped s
  WHERE NOT EXISTS (SELECT 1 FROM duplicate_releases d WHERE d.release_id = s.release_id)
    AND NOT EXISTS (SELECT 1 FROM existing_conflicts c WHERE c.release_id = s.release_id)
    AND NOT EXISTS (
      SELECT 1 FROM work_identity_claims c WHERE c.kind = s.kind AND c.value = s.value
    )
)${insert}
SELECT
  (SELECT count(DISTINCT release_id)::int FROM candidates) AS releases_to_claim,
  (SELECT count(*)::int FROM candidates) AS claims_to_insert,
  ${insertedCount} AS claims_inserted,
  (SELECT count(DISTINCT s.release_id)::int FROM scoped s JOIN duplicate_releases d USING (release_id))
    AS duplicate_releases_skipped,
  (SELECT count(*)::int FROM existing_conflicts) AS releases_with_claim_conflicts,
  (SELECT coalesce(jsonb_agg(sample ORDER BY release_id, kind, value), '[]'::jsonb)
   FROM (SELECT * FROM candidates ORDER BY release_id, kind, value LIMIT 10) sample)
    AS sample;
`);
}
