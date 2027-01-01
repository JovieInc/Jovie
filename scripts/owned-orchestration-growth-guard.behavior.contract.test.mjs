import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { collectNewFiles, main } from './owned-orchestration-growth-guard.mjs';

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
`;

function initGuardRepo(root) {
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  git('init');
  git('config', 'user.email', 'guard@example.test');
  git('config', 'user.name', 'guard');
  mkdirSync(join(root, 'canon'));
  writeFileSync(
    join(root, 'canon/schedulers.json'),
    JSON.stringify({
      platforms: { gem: { id: 'gem:lanes-tick' } },
      grandfathered: [],
    })
  );
  git('add', '.');
  git('commit', '-m', 'base');
  return git;
}

test('renaming a scheduling file to factory-ratchet-sla.mjs still fails', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-rename-'));
  try {
    const git = initGuardRepo(root);
    const base = git('rev-parse', 'HEAD').trim();
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(
      join(root, 'scripts/lib/factory-heartbeat-sla.mjs'),
      DISGUISED_CONTROLLER
    );
    git('add', '.');
    git('commit', '-m', 'add heartbeat controller');
    git(
      'mv',
      'scripts/lib/factory-heartbeat-sla.mjs',
      'scripts/lib/factory-ratchet-sla.mjs'
    );
    git('commit', '-m', 'rename to innocuous sla path');
    const head = git('rev-parse', 'HEAD').trim();
    assert.deepEqual(collectNewFiles(root, base, head), [
      'scripts/lib/factory-ratchet-sla.mjs',
    ]);
    assert.equal(
      main(root, { TURBO_SCM_BASE: base, OWNED_ORCH_HEAD_REF: head }),
      1
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('adding orchestration as scripts/lib/foo.mjs still fails', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-foo-'));
  try {
    const git = initGuardRepo(root);
    const base = git('rev-parse', 'HEAD').trim();
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(join(root, 'scripts/lib/foo.mjs'), DISGUISED_CONTROLLER);
    git('add', '.');
    git('commit', '-m', 'add disguised controller');
    const head = git('rev-parse', 'HEAD').trim();
    assert.equal(
      main(root, { TURBO_SCM_BASE: base, OWNED_ORCH_HEAD_REF: head }),
      1
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a genuine read-only SLA calculator at factory-ratchet-sla.mjs passes', () => {
  const root = mkdtempSync(join(tmpdir(), 'owned-orch-sla-'));
  try {
    const git = initGuardRepo(root);
    const base = git('rev-parse', 'HEAD').trim();
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(
      join(root, 'scripts/lib/factory-ratchet-sla.mjs'),
      READONLY_SLA
    );
    git('add', '.');
    git('commit', '-m', 'add sla calculator');
    const head = git('rev-parse', 'HEAD').trim();
    assert.equal(
      main(root, { TURBO_SCM_BASE: base, OWNED_ORCH_HEAD_REF: head }),
      0
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
