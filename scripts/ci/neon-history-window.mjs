#!/usr/bin/env node
// Keep 7 days of Neon history, so that a mistake can be undone for a week.
//
// Changes that one project setting, reads it back, and fails if anything else
// about the project moved. Running it again changes nothing.
//
// Run: Actions > Neon Scheduled Branch Cleanup > keep_history.
// Way back: set HISTORY_SECONDS to 86400 and run it again.

import { pathToFileURL } from 'node:url';
import { neonClient } from './neon-restore-proof.mjs';

export const HISTORY_SECONDS = 7 * 24 * 60 * 60;

/** Settings that a change of the history window must leave alone. */
const guarded = project =>
  JSON.stringify([
    project.id,
    project.name,
    project.pg_version,
    project.region_id,
    project.settings,
    project.default_endpoint_settings,
  ]);

export async function keepHistory({ neon, log = console.log }) {
  const { project: before } = await neon('');
  log(`History before: ${before.history_retention_seconds / 3600} hours.`);
  if (before.history_retention_seconds !== HISTORY_SECONDS)
    await neon('', {
      method: 'PATCH',
      body: { project: { history_retention_seconds: HISTORY_SECONDS } },
    });
  const { project: after } = await neon('');
  log(`History now: ${after.history_retention_seconds / 3600} hours.`);
  if (after.history_retention_seconds !== HISTORY_SECONDS)
    throw new Error('Neon did not keep the new history window');
  if (guarded(after) !== guarded(before))
    throw new Error('Another project setting changed at the same time');
  log('No other project setting changed.');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { NEON_API_KEY, NEON_PROJECT_ID } = process.env;
  if (!NEON_API_KEY || !NEON_PROJECT_ID)
    throw new Error('Run this from its workflow');
  await keepHistory({
    neon: neonClient({ apiKey: NEON_API_KEY, projectId: NEON_PROJECT_ID }),
  });
}
