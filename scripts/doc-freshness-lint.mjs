#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUnitShardDurations } from '../apps/web/scripts/check-unit-shard-durations.mjs';
import {
  loadDocFreshnessRegistry,
  runDocFreshnessLint,
} from './lib/doc-freshness.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const includeGardeningOnly = process.argv.includes('--include-gardening');

const registry = loadDocFreshnessRegistry();
const result = runDocFreshnessLint(registry, { includeGardeningOnly });

// A qualification finding is visible but cannot change the existing gate exit.
console.log(
  `doc-review-qualification: ${JSON.stringify(result.qualification)}`
);

const shardDurations = checkUnitShardDurations(
  JSON.parse(
    readFileSync(
      path.join(repoRoot, 'apps/web/tests/unit-shard-durations.json'),
      'utf8'
    )
  )
);
if (!shardDurations.ok) {
  console.error('unit-shard-durations freshness/coverage check failed\n');
  for (const issue of shardDurations.issues) {
    console.error(`  - ${issue}`);
  }
  process.exit(1);
}

if (result.violations.length > 0) {
  console.error('doc-freshness: found documentation drift\n');
  for (const violation of result.violations) {
    console.error(`[${violation.kind}] ${violation.file ?? violation.id}`);
    if (violation.target) {
      console.error(`  link: ${violation.target}`);
    }
    if (violation.expected && violation.actual) {
      console.error(
        `  marker: expected ${violation.expected}, actual ${violation.actual}`
      );
    }
    if (violation.lineCount) {
      console.error(
        `  lines: ${violation.lineCount} (max ${violation.maxLines})`
      );
    }
    console.error(`  fix: ${violation.remediation}`);
    console.error('');
  }
  process.exit(1);
}

console.log(
  `doc-freshness: ok (${result.scanned.crossLinkFiles} cross-link files, ` +
    `${result.scanned.agentsMapLines} AGENTS map lines, ` +
    `${result.scanned.reviewedDocuments} source-bound document reviews)`
);
