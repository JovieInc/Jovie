#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import {
  planFlakyTestFiling,
  planWorkflowRerunFiling,
} from './lib/flaky-test-filing.mjs';
import { upsertLinearIssueByTitleFingerprint } from './lib/linear-issue-intake.mjs';

async function main() {
  if (process.argv[2] === '--workflow-rerun-evidence') {
    const rows = JSON.parse(
      readFileSync('workflow-rerun-evidence.json', 'utf8')
    );
    for (const plan of planWorkflowRerunFiling(
      rows,
      process.env.GITHUB_REPOSITORY
    )) {
      await file(plan);
    }
    return;
  }
  const ratchetFailed =
    process.env.RATCHET_FAILED === 'true' ||
    process.env.RATCHET_STATUS === 'failure';
  const plan = planFlakyTestFiling({
    ratchetFailed,
    flakyCount: process.env.FLAKY_COUNT || '0',
    runUrl: process.env.RUN_URL || '',
  });
  if (!plan) {
    console.log('Skipping remediation:flaky-test-filing (ratchet is green).');
    return;
  }
  await file(plan);
}

async function file(plan) {
  const result = await upsertLinearIssueByTitleFingerprint(plan);
  if (!result.ok) {
    throw new Error(`Linear intake failed: ${result.reason}`);
  }
  console.log(JSON.stringify(result));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
