#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listWebUnitShardStructuralCiExcludes } from '../../../scripts/lib/web-unit-shard-structural-ci-excludes.mjs';
import {
  CI_RESERVED_MS,
  loadDurations,
  partitionByDuration,
} from './vitest-duration-sequencer.mjs';

const SHARD_COUNT = 14;
const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const STATIC_EXCLUDE_PREFIXES = [
  'tests/e2e/',
  'tests/eval/',
  'tests/audit/',
  'tests/performance/',
  'tests/integration/',
  'tests/a11y/',
  'tests/docs-guides/',
  'tests/product-screenshots/',
  'tests/visual-qa/',
];

function listShardableTestFiles({ peelStructuralCi = true } = {}) {
  const structuralExcludes = peelStructuralCi
    ? new Set(listWebUnitShardStructuralCiExcludes(webRoot))
    : new Set();
  return execFileSync('git', ['ls-files', '--', '.'], {
    cwd: webRoot,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\n')
    .map(line => line.trim())
    .filter(line => {
      if (!/\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(line)) return false;
      if (STATIC_EXCLUDE_PREFIXES.some(prefix => line.startsWith(prefix))) {
        return false;
      }
      if (structuralExcludes.has(line)) return false;
      return true;
    });
}

export function reportUnitShardBalance(
  durations = loadDurations(),
  { peelStructuralCi = true } = {}
) {
  const keys = listShardableTestFiles({ peelStructuralCi });
  const buckets = partitionByDuration(
    keys,
    SHARD_COUNT,
    durations,
    CI_RESERVED_MS
  );
  const loads = buckets.map((bucket, index) => {
    const load =
      (CI_RESERVED_MS[`${index + 1}/${SHARD_COUNT}`] ?? 0) +
      bucket.reduce(
        (sum, file) => sum + (durations.files.get(file) ?? durations.defaultMs),
        0
      );
    return { shard: `${index + 1}/${SHARD_COUNT}`, load, files: bucket.length };
  });
  const values = loads.map(entry => entry.load);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return { shardCount: SHARD_COUNT, loads, min, max, spread: max - min };
}

export function main() {
  const legacy = process.argv.includes('--legacy-peel');
  const report = reportUnitShardBalance(loadDurations(), {
    peelStructuralCi: !legacy,
  });
  console.log(JSON.stringify(report, null, 2));
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
