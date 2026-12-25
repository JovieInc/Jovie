#!/usr/bin/env node
// Read-only production SQL for agents and operators.
//
//   scripts/db/prod-read.mjs "select count(*) from creator_profiles"
//   scripts/db/prod-read.mjs --audience-gaps
//
// Connects to the direct (non-pooler) Neon endpoint and wraps the query in
// BEGIN READ ONLY ... COMMIT with a session-wide read-only default, so it
// cannot write and nothing it sets can leak into pooled app connections.
// DATABASE_URL comes from the environment, else from Doppler jovie-web/prd.
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  directNeonUrl,
  findSessionScopedSql,
  readOnlyStatementError,
  SAFE_READ_ONLY_GUIDANCE,
} from '../lib/pg-session-scope.mjs';

// Session-wide read-only default on the direct (unpooled) connection: even a
// transaction the query opens itself cannot write. It ends with the session.
export const READ_ONLY_PGOPTIONS = '-c default_transaction_read_only=on';

export function buildPsqlArgs(databaseUrl, query) {
  const match = findSessionScopedSql(query);
  if (match) {
    throw new Error(
      `Refusing session-scoped SQL (${match}).\n${SAFE_READ_ONLY_GUIDANCE}`
    );
  }
  const invalid = readOnlyStatementError(query);
  if (invalid) {
    throw new Error(`Refusing query (${invalid}); pass one read statement.`);
  }
  return [
    directNeonUrl(databaseUrl),
    '-X',
    '-A',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    'BEGIN READ ONLY',
    '-c',
    query,
    '-c',
    'COMMIT',
  ];
}

// Count-only daily diagnostic. Intentional removals are indistinguishable
// from lost contacts. Legacy fingerprints give an upper bound, not proof.
export async function audienceGapCounts() {
  const { INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN } = await import(
    '../../apps/web/lib/utils/email.ts'
  );
  const pattern = INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN.replaceAll("'", "''");
  return `WITH contacts AS (
      SELECT DISTINCT 'confirmed' AS source, creator_profile_id, lower(trim(email)) AS address
      FROM notification_subscriptions
      WHERE channel = 'email' AND confirmed_at IS NOT NULL AND unsubscribed_at IS NULL
      UNION ALL
      SELECT DISTINCT 'promo', creator_profile_id, lower(trim(email)) FROM promo_download_events
    ), missing AS (
      SELECT source FROM contacts c
      WHERE address <> '' AND address !~* '${pattern}'
        AND NOT EXISTS (
          SELECT 1 FROM audience_members a
          WHERE a.creator_profile_id = c.creator_profile_id AND lower(trim(a.email)) = c.address
        )
    )
    SELECT 'confirmed_missing' AS metric, count(*) AS total FROM missing WHERE source = 'confirmed'
    UNION ALL SELECT 'promo_missing', count(*) FROM missing WHERE source = 'promo'
    UNION ALL SELECT 'legacy_network', count(*) FROM audience_members
    WHERE (type <> 'anonymous' OR email IS NOT NULL OR phone IS NOT NULL)
      AND fingerprint ~ '^[0-9a-f]{64}$'
      AND (email IS NULL OR trim(email) !~* '${pattern}')`;
}

function productionDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  return execFileSync(
    'doppler',
    [
      'secrets',
      'get',
      'DATABASE_URL',
      '-p',
      'jovie-web',
      '-c',
      'prd',
      '--plain',
    ],
    { encoding: 'utf8' }
  ).trim();
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const input = process.argv.slice(2).join(' ').trim();
  const query = input === '--audience-gaps' ? await audienceGapCounts() : input;
  if (!query) {
    process.stderr.write('Usage: scripts/db/prod-read.mjs "<select ...>"\n');
    process.exit(64);
  }
  let args;
  try {
    args = buildPsqlArgs(productionDatabaseUrl(), query);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(2);
  }
  const result = spawnSync('psql', args, {
    stdio: 'inherit',
    env: { ...process.env, PGOPTIONS: READ_ONLY_PGOPTIONS },
  });
  process.exit(result.status ?? 1);
}
