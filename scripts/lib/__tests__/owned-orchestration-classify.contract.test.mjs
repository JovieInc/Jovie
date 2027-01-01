import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  contentImplementsOrchestrationBehavior,
  contentSchedulesDispatchesOrControls,
  isReadOnlyMetricOrSlaHelper,
  shouldBlockNewOwnedOrchestrationFile,
} from '../owned-orchestration-classify.mjs';

/** Scheduling loop + worker spawn, no freeze filename tokens. */
const DISGUISED_CONTROLLER = `import { spawn } from 'node:child_process';

export function startFactoryRatchet() {
  setInterval(() => {
    spawn('node', ['scripts/lib/work.mjs'], { stdio: 'ignore' });
  }, 30_000);
}
`;

const READONLY_SLA = `/**
 * Read-only factory SLA calculator. Prints remaining budget. No new loop.
 */

export const MERGE_QUEUE_SLA = {
  id: 'merge-queue',
  slaMinutes: 60,
  heal: 're-enqueue',
};

export function remainingMs(startedAt, slaMs, nowMs) {
  return Math.max(0, slaMs - (nowMs - startedAt));
}

export function slaBreached(startedAt, slaMs, nowMs) {
  return remainingMs(startedAt, slaMs, nowMs) === 0;
}
`;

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

test('innocuous filenames still block scheduling and spawn behavior', () => {
  for (const file of [
    'scripts/lib/factory-ratchet-sla.mjs',
    'scripts/lib/foo.mjs',
  ]) {
    assert.equal(
      contentImplementsOrchestrationBehavior(file, DISGUISED_CONTROLLER),
      true,
      file
    );
    assert.equal(
      isReadOnlyMetricOrSlaHelper(file, DISGUISED_CONTROLLER),
      false,
      file
    );
    assert.equal(
      shouldBlockNewOwnedOrchestrationFile(
        file,
        DISGUISED_CONTROLLER,
        new Set()
      ),
      true,
      file
    );
  }
});

test('a Read-only comment does not hide scheduling plus spawn', () => {
  const body = `/** Read-only factory SLA calculator. No new loop. */\n${DISGUISED_CONTROLLER}`;
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(
      'scripts/lib/factory-ratchet-sla.mjs',
      body,
      new Set()
    ),
    true
  );
});

test('a genuine read-only SLA calculator does not trip the behavior check', () => {
  const file = 'scripts/lib/factory-ratchet-sla.mjs';
  assert.equal(isReadOnlyMetricOrSlaHelper(file, READONLY_SLA), true);
  assert.equal(
    contentImplementsOrchestrationBehavior(file, READONLY_SLA),
    false
  );
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(file, READONLY_SLA, new Set()),
    false
  );
});

test('lease and reconcile controllers are blocked without freeze names', () => {
  const body = `export async function run() {
  while (true) {
    const lease = await acquireLease('factory');
    if (lease) await runController(lease);
  }
}
`;
  assert.equal(
    shouldBlockNewOwnedOrchestrationFile(
      'scripts/lib/foo.mjs',
      body,
      new Set()
    ),
    true
  );
});

function readSnippet(repoPath, max = 2000) {
  const root = join(import.meta.dirname, '..', '..', '..');
  return readFileSync(join(root, repoPath), 'utf8').slice(0, max);
}
