#!/usr/bin/env node

import {
  loadDocFreshnessRegistry,
  runDocFreshnessLint,
} from './lib/doc-freshness.mjs';

const registry = loadDocFreshnessRegistry();
const result = runDocFreshnessLint(registry);

// A qualification finding is visible but cannot change the existing gate exit.
console.log(
  `doc-review-qualification: ${JSON.stringify(result.qualification)}`
);

if (result.violations.length > 0) {
  console.error('doc-freshness: found documentation drift\n');
  for (const violation of result.violations) {
    console.error(`[${violation.kind}] ${violation.file}`);
    if ('target' in violation) {
      console.error(`  link: ${violation.target}`);
    }
    if ('lineCount' in violation) {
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
