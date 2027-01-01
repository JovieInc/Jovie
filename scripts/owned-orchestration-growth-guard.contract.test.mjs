import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  collectNewFiles,
  evaluateViolations,
  isCandidatePath,
  main,
  parseNewFiles,
  resolveOwnedOrchDiffBase,
  schedulerIdsFromJson,
} from './owned-orchestration-growth-guard.mjs';

const ids = (...values) => new Set(values);

test('a new orchestration file under an audited prefix fails', () => {
  const errors = evaluateViolations({
    root: process.cwd(),
    newFiles: ['scripts/ovie-factory/new-dispatch.mts'],
    headRef: 'HEAD',
    exceptionPaths: new Set(),
    baseSchedulerIds: ids('gem:lanes-tick'),
    headSchedulerIds: ids('gem:lanes-tick'),
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /scripts\/ovie-factory\/new-dispatch\.mts/);
});

test('a new resilience helper under backlog-orchestrator passes', () => {
  const errors = evaluateViolations({
    root: process.cwd(),
    newFiles: ['scripts/backlog-orchestrator/triage-sweep-resilience.mjs'],
    headRef: 'HEAD',
    exceptionPaths: new Set(),
    baseSchedulerIds: ids('gem:lanes-tick'),
    headSchedulerIds: ids('gem:lanes-tick'),
  });
  assert.equal(errors.length, 0);
});

test('generic new workflow paths are candidates for semantic classification', () => {
  assert.equal(isCandidatePath('.github/workflows/weekly-hygiene.yml'), true);
  assert.equal(
    isCandidatePath(
      '.github/workflows/owned-orchestration-growth-evidence.yml'
    ),
    false
  );
});

test('a new required-check workflow with only merge_group trigger passes', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-mq-'));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  try {
    git('init');
    git('config', 'user.email', 'guard@example.test');
    git('config', 'user.name', 'guard');
    mkdirSync(join(root, 'canon'));
    writeFileSync(
      join(root, 'canon/schedulers.json'),
      JSON.stringify({ platforms: {}, grandfathered: [] })
    );
    git('add', '.');
    git('commit', '-m', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    writeFileSync(
      join(root, '.github/workflows/new-required-guard.yml'),
      `name: New guard
on:
  pull_request:
    branches: [main]
  merge_group:
    types: [checks_requested]
jobs:
  guard:
    runs-on: ubuntu-24.04
    steps:
      - run: node scripts/example-guard.mjs
`
    );
    git('add', '.');
    git('commit', '-m', 'add guard workflow');
    const head = git('rev-parse', 'HEAD').trim();
    const errors = evaluateViolations({
      root,
      newFiles: ['.github/workflows/new-required-guard.yml'],
      headRef: head,
      exceptionPaths: new Set(),
      baseSchedulerIds: ids(),
      headSchedulerIds: ids(),
    });
    assert.equal(errors.length, 0);
    assert.equal(
      main(root, { TURBO_SCM_BASE: base, OWNED_ORCH_HEAD_REF: head }),
      0
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a new workflow that merges pull requests is still blocked', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-merge-'));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  try {
    git('init');
    git('config', 'user.email', 'guard@example.test');
    git('config', 'user.name', 'guard');
    mkdirSync(join(root, 'canon'));
    writeFileSync(
      join(root, 'canon/schedulers.json'),
      JSON.stringify({ platforms: {}, grandfathered: [] })
    );
    git('add', '.');
    git('commit', '-m', 'base');
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    writeFileSync(
      join(root, '.github/workflows/generic-merge-controller.yml'),
      `name: Merge controller
on:
  workflow_dispatch:
jobs:
  merge:
    runs-on: ubuntu-24.04
    steps:
      - run: node scripts/merge-queue-backend.mjs
`
    );
    git('add', '.');
    git('commit', '-m', 'add merge workflow');
    const head = git('rev-parse', 'HEAD').trim();
    const errors = evaluateViolations({
      root,
      newFiles: ['.github/workflows/generic-merge-controller.yml'],
      headRef: head,
      exceptionPaths: new Set(),
      baseSchedulerIds: ids(),
      headSchedulerIds: ids(),
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /generic-merge-controller\.yml/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a new generic workflow fails when content schedules', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-wf-'));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  try {
    git('init');
    git('config', 'user.email', 'guard@example.test');
    git('config', 'user.name', 'guard');
    mkdirSync(join(root, 'canon'));
    writeFileSync(
      join(root, 'canon/schedulers.json'),
      JSON.stringify({ platforms: {}, grandfathered: [] })
    );
    git('add', '.');
    git('commit', '-m', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    writeFileSync(
      join(root, '.github/workflows/weekly-hygiene.yml'),
      `name: Hygiene
on:
  schedule:
    - cron: '0 12 * * 1'
jobs:
  noop:
    runs-on: ubuntu-24.04
    steps:
      - run: echo ok
`
    );
    git('add', '.');
    git('commit', '-m', 'add scheduled workflow');
    const head = git('rev-parse', 'HEAD').trim();
    const errors = evaluateViolations({
      root,
      newFiles: ['.github/workflows/weekly-hygiene.yml'],
      headRef: head,
      exceptionPaths: new Set(),
      baseSchedulerIds: ids(),
      headSchedulerIds: ids(),
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /weekly-hygiene\.yml/);
    const resolved = resolveOwnedOrchDiffBase(root, {
      TURBO_SCM_BASE: head,
      OWNED_ORCH_HEAD_REF: head,
    });
    assert.equal(resolved.base, head);
    const behindMain = resolveOwnedOrchDiffBase(root, {
      TURBO_SCM_BASE: head,
      OWNED_ORCH_HEAD_REF: base,
    });
    assert.equal(behindMain.base, base);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a new dispatcher, queue, or controller outside those prefixes still fails', () => {
  for (const file of [
    'scripts/merge-queue-intake.mjs',
    '.github/workflows/cross-family-enroll-hold.yml',
    'scripts/hostops/new-production-controller.mjs',
    'apps/web/scripts/overnight-qa-controller.ts',
  ]) {
    const errors = evaluateViolations({
      root: process.cwd(),
      newFiles: [file],
      headRef: 'HEAD',
      exceptionPaths: new Set(),
      baseSchedulerIds: ids(),
      headSchedulerIds: ids(),
    });
    assert.equal(errors.length, 1, file);
  }
});

test('editing an existing audited file is not a new file', () => {
  const errors = evaluateViolations({
    root: process.cwd(),
    newFiles: [],
    headRef: 'HEAD',
    exceptionPaths: new Set(),
    baseSchedulerIds: ids('gem:lanes-tick'),
    headSchedulerIds: ids('gem:lanes-tick'),
  });
  assert.equal(errors.length, 0);
});

test('deleting or shrinking the scheduler registry passes', () => {
  const errors = evaluateViolations({
    root: process.cwd(),
    newFiles: [],
    headRef: 'HEAD',
    exceptionPaths: new Set(),
    baseSchedulerIds: ids('gem:lanes-tick', 'mac:ops-tick'),
    headSchedulerIds: ids('gem:lanes-tick'),
  });
  assert.equal(errors.length, 0);
});

test('a new scheduler registry id fails', () => {
  const errors = evaluateViolations({
    root: process.cwd(),
    newFiles: [],
    headRef: 'HEAD',
    exceptionPaths: new Set(),
    baseSchedulerIds: ids('gem:lanes-tick'),
    headSchedulerIds: ids('gem:lanes-tick', 'cloudflare:new-hub'),
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /cloudflare:new-hub/);
});

test('product clocks, UI controllers, tests, docs, and this guard stay out of scope', () => {
  for (const file of [
    'apps/web/lib/ingestion/scheduler.ts',
    'apps/web/app/api/cron/queue-tick/route.ts',
    'scripts/skill-evals/schedule.mjs',
    'scripts/lanes/lane_runner.test.py',
    'scripts/lanes/README.md',
    'scripts/owned-orchestration-growth-guard.mjs',
    'scripts/owned-orchestration-growth-guard.contract.test.mjs',
    'scripts/owned-orchestration-growth-guard.behavior.contract.test.mjs',
    'apps/web/components/QueueController.tsx',
  ]) {
    assert.equal(isCandidatePath(file), false, file);
  }
});

test('guarded-tree files are candidates even with innocuous names', () => {
  assert.equal(isCandidatePath('scripts/lib/factory-ratchet-sla.mjs'), true);
  assert.equal(isCandidatePath('scripts/lib/foo.mjs'), true);
});

test('parseNewFiles treats adds and rename destinations as new', () => {
  assert.deepEqual(
    parseNewFiles(
      [
        'A\tscripts/lanes/new.py',
        'R100\tscripts/old.py\tscripts/lanes/moved.py',
        'M\tscripts/lanes/lane_runner.py',
      ].join('\n')
    ),
    ['scripts/lanes/new.py', 'scripts/lanes/moved.py']
  );
});

test('schedulerIdsFromJson reads platform and grandfathered ids', () => {
  const parsed = schedulerIdsFromJson(
    JSON.stringify({
      platforms: { gem: { id: 'gem:lanes-tick' } },
      grandfathered: ['github:jovie:production-continuity'],
    })
  );
  assert.ok(parsed instanceof Set);
  assert.deepEqual([...parsed].sort(), [
    'gem:lanes-tick',
    'github:jovie:production-continuity',
  ]);
});

test('the live guard fails a fixture repo that adds a lanes dispatcher', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-'));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  try {
    git('init');
    git('config', 'user.email', 'guard@example.test');
    git('config', 'user.name', 'guard');
    mkdirSync(join(root, 'canon'));
    mkdirSync(join(root, 'scripts/lanes'), { recursive: true });
    writeFileSync(
      join(root, 'canon/schedulers.json'),
      JSON.stringify({
        platforms: { gem: { id: 'gem:lanes-tick' } },
        grandfathered: [],
      })
    );
    writeFileSync(join(root, 'scripts/lanes/lane_runner.py'), 'print(1)\n');
    git('add', '.');
    git('commit', '-m', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    writeFileSync(
      join(root, 'scripts/lanes/cloud_lane_dispatch.py'),
      'print(2)\n'
    );
    git('add', '.');
    git('commit', '-m', 'add dispatcher');
    assert.deepEqual(collectNewFiles(root, base), [
      'scripts/lanes/cloud_lane_dispatch.py',
    ]);
    assert.equal(main(root, { TURBO_SCM_BASE: base }), 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the live guard passes a fixture repo that only edits an existing lanes file', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-edit-'));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  try {
    git('init');
    git('config', 'user.email', 'guard@example.test');
    git('config', 'user.name', 'guard');
    mkdirSync(join(root, 'canon'));
    mkdirSync(join(root, 'scripts/lanes'), { recursive: true });
    writeFileSync(
      join(root, 'canon/schedulers.json'),
      JSON.stringify({
        platforms: { gem: { id: 'gem:lanes-tick' } },
        grandfathered: [],
      })
    );
    writeFileSync(join(root, 'scripts/lanes/lane_runner.py'), 'print(1)\n');
    git('add', '.');
    git('commit', '-m', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    writeFileSync(join(root, 'scripts/lanes/lane_runner.py'), 'print(2)\n');
    git('add', '.');
    git('commit', '-m', 'edit');
    assert.equal(main(root, { TURBO_SCM_BASE: base }), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
