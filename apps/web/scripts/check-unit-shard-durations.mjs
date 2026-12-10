#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const MAP_PATH = path.join(webRoot, 'tests/unit-shard-durations.json');

/** Heavy files that must stay in the map once they exist in the suite. */
export const REQUIRED_DURATION_FILES = Object.freeze([
  'tests/helpers/golden-path-catalog-fixture.test.ts',
]);

export const MAX_MAP_AGE_MS = 21 * 24 * 60 * 60 * 1000;

export function checkUnitShardDurations(
  raw,
  now = Date.now(),
  { maxAgeMs = MAX_MAP_AGE_MS } = {}
) {
  const issues = [];
  if (!raw || typeof raw !== 'object') {
    issues.push('unit-shard-durations.json is missing or not an object');
    return { ok: false, issues };
  }
  const refreshedAt = raw.source?.refreshedAt;
  if (
    typeof refreshedAt !== 'string' ||
    Number.isNaN(Date.parse(refreshedAt))
  ) {
    issues.push('source.refreshedAt must be an ISO timestamp');
  } else if (now - Date.parse(refreshedAt) > maxAgeMs) {
    issues.push(
      `source.refreshedAt is older than ${Math.round(maxAgeMs / 86_400_000)} days`
    );
  }
  if (
    !Array.isArray(raw.source?.mergeGroupRuns) ||
    raw.source.mergeGroupRuns.length === 0
  ) {
    issues.push(
      'source.mergeGroupRuns must list at least one green merge-group run'
    );
  }
  const files = raw.files && typeof raw.files === 'object' ? raw.files : {};
  for (const file of REQUIRED_DURATION_FILES) {
    if (!(file in files)) {
      issues.push(`missing duration entry for required heavy file: ${file}`);
    }
  }
  return { ok: issues.length === 0, issues };
}

export function main() {
  let raw;
  try {
    raw = JSON.parse(readFileSync(MAP_PATH, 'utf8'));
  } catch (error) {
    console.error(
      `::error::Cannot read ${MAP_PATH}: ${error?.message ?? error}`
    );
    process.exitCode = 1;
    return;
  }
  const result = checkUnitShardDurations(raw);
  if (result.ok) {
    console.log('unit-shard-durations.json freshness and coverage OK');
    return;
  }
  for (const issue of result.issues) {
    console.error(`::error::${issue}`);
  }
  process.exitCode = 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
