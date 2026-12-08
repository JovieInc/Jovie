#!/usr/bin/env tsx

import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { neon } from '@neondatabase/serverless';
import { unambiguousWorkClaimsStatement } from '@/lib/db/unambiguous-work-claims';

export async function backfillUnambiguousWorkClaims(
  args: string[],
  databaseUrl: string | undefined
) {
  const { values } = parseArgs({
    args,
    options: {
      apply: { type: 'boolean', default: false },
      'profile-id': { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(
      'Usage: tsx scripts/backfill-unambiguous-work-claims.ts [--profile-id UUID] [--apply]\n' +
        'Set WORK_CLAIMS_DATABASE_URL to the target Neon database. Defaults to dry run.'
    );
    return;
  }

  const profileId = values['profile-id'] ?? null;
  if (
    profileId !== null &&
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(profileId)
  ) {
    throw new Error('--profile-id must be a UUID');
  }

  if (!databaseUrl) {
    throw new Error('Set WORK_CLAIMS_DATABASE_URL to the target Neon database');
  }

  const query = neon(databaseUrl);
  const statement = unambiguousWorkClaimsStatement(values.apply, profileId);
  const [report] = await query.query(statement.sql, statement.params);
  console.log(
    JSON.stringify({ apply: values.apply, profileId, ...report }, null, 2)
  );
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  void backfillUnambiguousWorkClaims(
    process.argv.slice(2),
    process.env.WORK_CLAIMS_DATABASE_URL
  ).catch(error => {
    console.error('Work claim backfill failed', error.message);
    process.exitCode = 1;
  });
}
