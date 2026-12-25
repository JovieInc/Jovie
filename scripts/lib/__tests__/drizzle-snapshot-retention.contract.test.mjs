import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { evaluateRepoHygiene } from '../../repo-hygiene-guard.mjs';
import {
  DRIZZLE_META_DIR,
  pruneSnapshots,
  snapshotRetentionErrors,
  supersededSnapshots,
} from '../drizzle-snapshot-retention.mjs';

const snapshot = number => `${DRIZZLE_META_DIR}/${number}_snapshot.json`;
const JOURNAL = `${DRIZZLE_META_DIR}/_journal.json`;
const WINDOW = ['0202', '0203', '0204'].map(snapshot);

test('keeps the newest snapshots by migration number', () => {
  assert.deepEqual(
    supersededSnapshots([
      snapshot('10000'),
      JOURNAL,
      snapshot('9999'),
      snapshot('9997'),
      snapshot('9998'),
      'apps/web/drizzle/migrations/9996_a.sql',
    ]),
    [snapshot('9997')]
  );
  assert.deepEqual(supersededSnapshots(WINDOW), []);
});

test('a change that adds a snapshot past the cap fails and names the prune', () => {
  const added = snapshot('0205');
  const [error, ...rest] = snapshotRetentionErrors({
    addedPaths: [added],
    trackedPaths: [...WINDOW, added, JOURNAL],
  });
  assert.equal(rest.length, 0);
  assert.match(error, /4 schema snapshots tracked \(cap 3\)/);
  assert.ok(error.endsWith(`git rm ${snapshot('0202')}`));
});

test('a snapshot numbered below older ones is renumbered, not deleted', () => {
  const added = snapshot('0184');
  const [error, ...rest] = snapshotRetentionErrors({
    addedPaths: [added],
    trackedPaths: [...WINDOW, added],
  });
  assert.equal(rest.length, 0);
  assert.match(error, /0184_snapshot\.json.*renumber/);
  assert.doesNotMatch(error, /git rm/);
});

test('pruning in the same change passes, and unrelated changes never fail', () => {
  assert.deepEqual(
    snapshotRetentionErrors({
      addedPaths: [snapshot('0205')],
      trackedPaths: [...WINDOW.slice(1), snapshot('0205')],
    }),
    []
  );
  assert.deepEqual(
    snapshotRetentionErrors({
      addedPaths: ['apps/web/lib/a.ts'],
      trackedPaths: [...WINDOW, snapshot('0205')],
    }),
    []
  );
});

test('repo-hygiene-guard, which PR Size Guard runs on every PR, enforces the cap', () => {
  const root = mkdtempSync(join(tmpdir(), 'jovie-snapshot-cap-'));
  try {
    const added = snapshot('0205');
    const { errors } = evaluateRepoHygiene({
      root,
      addedPaths: [added],
      addedRegularPaths: [],
      changedPaths: [],
      trackedPaths: [...WINDOW, added],
    });
    assert.equal(
      errors.filter(error => error.includes('schema snapshots tracked')).length,
      1
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('prune removes only superseded snapshots from the worktree', () => {
  const root = mkdtempSync(join(tmpdir(), 'jovie-snapshot-prune-'));
  try {
    mkdirSync(join(root, DRIZZLE_META_DIR), { recursive: true });
    for (const path of [...WINDOW, snapshot('0205'), JOURNAL])
      writeFileSync(join(root, path), '{}');
    assert.deepEqual(pruneSnapshots(root), [snapshot('0202')]);
    assert.deepEqual(readdirSync(join(root, DRIZZLE_META_DIR)).sort(), [
      '0203_snapshot.json',
      '0204_snapshot.json',
      '0205_snapshot.json',
      '_journal.json',
    ]);
    assert.deepEqual(pruneSnapshots(root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('drizzle:generate runs the pruning wrapper', () => {
  const { scripts } = JSON.parse(
    readFileSync(resolve('apps/web/package.json'), 'utf8')
  );
  assert.equal(
    scripts['drizzle:generate'],
    'node ../../scripts/drizzle-generate.mjs'
  );
});
