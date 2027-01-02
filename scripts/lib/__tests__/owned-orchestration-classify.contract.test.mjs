import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  contentSchedulesDispatchesOrControls,
  shouldBlockNewOwnedOrchestrationFile,
} from '../owned-orchestration-classify.mjs';

test('README and fixtures are never blocked', () => {
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(
      'scripts/lanes/README.md',
      '# lanes\n',
      new Set()
    ),
    false
  );
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(
      'scripts/lanes/fixtures/sample.json',
      '{}',
      new Set()
    ),
    false
  );
});

test('retry/resilience helpers without dispatch loops pass', () => {
  const resilience = `export async function requestBoundedAssessment() { return 1; }
export function triageSweepReceiptForError(error) { throw error; }
`;
  assert.equal(
    contentSchedulesDispatchesOrControls(
      'scripts/backlog-orchestrator/triage-sweep-resilience.mjs',
      resilience
    ),
    false
  );
});

test('cloud lane dispatch chokepoint is blocked', () => {
  const sample = readSnippet('scripts/lanes/cloud_lane_dispatch.py');
  assert.equal(
    contentSchedulesDispatchesOrControls(
      'scripts/lanes/cloud_lane_dispatch.py',
      sample
    ),
    true
  );
});

test('build cache metric readout is report-only', () => {
  const sample = readSnippet('scripts/lanes/build_cache_metric.py', 3500);
  assert.equal(
    contentSchedulesDispatchesOrControls(
      'scripts/lanes/build_cache_metric.py',
      sample
    ),
    false
  );
});

test('standard merge_group required-check workflows are allowed', () => {
  const requiredCheck = `name: Company Guards
on:
  pull_request:
    branches: [main]
  merge_group:
    types: [checks_requested]
jobs:
  guard:
    runs-on: ubuntu-24.04
    steps:
      - run: node scripts/company-guards/run.mjs
`;
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(
      '.github/workflows/new-required-guard.yml',
      requiredCheck,
      new Set()
    ),
    false
  );
});

test('generic workflow filenames are classified by content', () => {
  const scheduled = `name: Hygiene
on:
  schedule:
    - cron: '0 12 * * 1'
jobs:
  noop:
    runs-on: ubuntu-24.04
    steps:
      - run: echo ok
`;
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(
      '.github/workflows/weekly-hygiene.yml',
      scheduled,
      new Set()
    ),
    true
  );
  const readOnly = `name: Docs
on:
  workflow_dispatch:
jobs:
  noop:
    runs-on: ubuntu-24.04
    steps:
      - run: echo metrics only
`;
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(
      '.github/workflows/weekly-hygiene.yml',
      readOnly,
      new Set()
    ),
    false
  );
});

test('exceptions list overrides semantic block', () => {
  const path = 'scripts/lanes/custom.py';
  const body = 'while True:\n  lane_runner.loop()\n';
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(path, body, new Set([path])),
    false
  );
});

function readSnippet(repoPath, max = 2000) {
  const root = join(import.meta.dirname, '..', '..', '..');
  return readFileSync(join(root, repoPath), 'utf8').slice(0, max);
}
