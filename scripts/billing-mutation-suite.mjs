#!/usr/bin/env node
/**
 * Opt-in billing journey mutation suite (ONB-101).
 *
 *   node scripts/billing-mutation-suite.mjs --journey pay
 *   node scripts/billing-mutation-suite.mjs --journey pay --list-only
 *   node scripts/billing-mutation-suite.mjs --list-journeys
 *
 * Wraps scripts/mutation-diff.mjs with the critical file set from
 * scripts/billing-mutation-journeys.json. Does not run in merge-queue CI.
 * Pay journey enforcement waits on SR-4 alias-build-mismatch clear; other
 * journeys wait on binary E2E.
 */

import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  criticalFilesForJourney,
  getBillingMutationJourney,
  listBillingMutationJourneyIds,
  loadBillingMutationJourneys,
  validateBillingMutationJourneys,
} from './lib/billing-mutation-journeys.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const { values } = parseArgs({
  options: {
    journey: { type: 'string' },
    'list-only': { type: 'boolean', default: false },
    'list-journeys': { type: 'boolean', default: false },
    'include-adjacent': { type: 'boolean', default: false },
    'max-files': { type: 'string' },
    'max-tests': { type: 'string' },
  },
  allowPositionals: false,
});

const manifest = loadBillingMutationJourneys();
const validation = validateBillingMutationJourneys(manifest);
if (validation.ok === false) {
  console.error('billing-mutation-journeys validation failed:');
  for (const err of validation.errors) console.error(`  - ${err}`);
  process.exit(1);
}

if (values['list-journeys']) {
  for (const id of listBillingMutationJourneyIds(manifest)) {
    const j = manifest.journeys[id];
    const n = criticalFilesForJourney(j).length;
    console.log(
      `${id}\t${n} critical\tenforceAfter=${j.enforceAfter}\t${j.title}`
    );
  }
  process.exit(0);
}

if (!values.journey) {
  console.error(
    'Usage: node scripts/billing-mutation-suite.mjs --journey <id> [--list-only] [--include-adjacent]\n' +
      `Journeys: ${listBillingMutationJourneyIds(manifest).join(', ')}`
  );
  process.exit(2);
}

const journey = getBillingMutationJourney(manifest, values.journey);
const files = [
  ...criticalFilesForJourney(journey),
  ...(values['include-adjacent'] ? (journey.adjacentFiles ?? []) : []),
];

if (files.length === 0) {
  console.error(`Journey ${values.journey} has an empty critical set`);
  process.exit(1);
}

const maxFiles = values['max-files'] ?? String(Math.max(files.length, 1));
const args = [
  join(repoRoot, 'scripts/mutation-diff.mjs'),
  '--files',
  files.join(','),
  '--scope',
  journey.scope === 'all' ? 'all' : 'high-risk',
  '--max-files',
  maxFiles,
];
if (values['max-tests']) {
  args.push('--max-tests', values['max-tests']);
}
if (values['list-only']) args.push('--list-only');

console.error(
  `[billing-mutation-suite] journey=${values.journey} files=${files.length} scope=${journey.scope} enforceAfter=${journey.enforceAfter}`
);

const result = spawnSync(process.execPath, args, {
  cwd: repoRoot,
  env: { ...process.env, CI: process.env.CI ?? 'true' },
  stdio: 'inherit',
});

process.exit(result.status === null ? 1 : result.status);
