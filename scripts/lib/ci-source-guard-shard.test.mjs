import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listAllChangedFiles, SOURCE_GUARDS } from '../ci-fast-lanes.mjs';
import {
  INTERNALLY_SHARDED_GUARDS,
  parseSourceGuardBase,
  parseSourceGuardShard,
  partitionSourceGuardEntries,
  shardSourceGuards,
} from './ci-source-guard-shard.mjs';
import { selectScriptContracts } from './script-contract-affected.mjs';

test('invalid source shard configuration fails closed', () => {
  assert.equal(parseSourceGuardShard(undefined), undefined);
  for (const value of [
    '',
    '0/8',
    '9/8',
    '1/0',
    '1/65',
    '1.5/8',
    '1/8x',
    '01/8',
    ' 1/8',
    '1',
  ]) {
    assert.throws(
      () => parseSourceGuardShard(value),
      /Invalid source guard shard/u
    );
  }
  assert.deepEqual(parseSourceGuardShard('3/8'), { index: 3, count: 8 });
});

test('all shard partitions preserve every catalog entry exactly once', () => {
  const entries = ['a', 'b c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
  const shards = Array.from({ length: 8 }, (_, index) =>
    partitionSourceGuardEntries(
      entries,
      parseSourceGuardShard(`${index + 1}/8`)
    )
  );
  assert.deepEqual(shards.flat().sort(), [...entries].sort());
  assert.equal(shards.filter(shard => shard.includes('b c')).length, 1);
  assert.deepEqual(partitionSourceGuardEntries(entries), entries);
  assert.deepEqual(
    partitionSourceGuardEntries([], parseSourceGuardShard('8/8')),
    []
  );
});

test('heavy guards split their work and ordinary guards run once across all workers', () => {
  const guards = [
    { id: 'cheap-a', command: 'node first.mjs' },
    { id: 'script-contracts', command: 'node "script-contract-affected.mjs"' },
    {
      id: 'merge-group-unit-guards',
      command: 'pnpm exec vitest run tests/guards',
    },
    { id: 'merged-with-base-invariants', command: "bash -c 'run-merged-pool'" },
    {
      id: 'web-source-read-tests',
      command: 'node "web-source-read-tests.mjs"',
    },
    { id: 'cheap-b', command: 'node last.mjs' },
  ];
  const jobs = Array.from({ length: 8 }, (_, index) =>
    shardSourceGuards(guards, parseSourceGuardShard(`${index + 1}/8`))
  );
  for (const id of ['cheap-a', 'cheap-b']) {
    assert.equal(jobs.flat().filter(guard => guard.id === id).length, 1);
  }
  for (const [index, job] of jobs.entries()) {
    const shard = `${index + 1}/8`;
    assert.equal(
      job.find(guard => guard.id === 'script-contracts').command,
      `node "script-contract-affected.mjs" --shard=${shard}`
    );
    assert.equal(
      job.find(guard => guard.id === 'merge-group-unit-guards').command,
      `pnpm exec vitest run tests/guards --shard=${shard}`
    );
    assert.equal(
      job.find(guard => guard.id === 'merged-with-base-invariants').command,
      `JOVIE_SOURCE_POOL_SHARD=${shard} bash -c 'run-merged-pool'`
    );
    assert.equal(
      job.find(guard => guard.id === 'web-source-read-tests').command,
      `node "web-source-read-tests.mjs" --shard=${shard}`
    );
  }
  assert.deepEqual(shardSourceGuards(guards), guards);
  assert.equal(guards[1].command, 'node "script-contract-affected.mjs"');
});

test('the internally sharded guard list stays explicit', () => {
  assert.deepEqual(
    [...INTERNALLY_SHARDED_GUARDS],
    ['script-contracts', 'merge-group-unit-guards', 'web-source-read-tests']
  );
  assert.ok(Object.isFrozen(INTERNALLY_SHARDED_GUARDS));
});

test('a changed heavy guard shape cannot silently shard only its last command', () => {
  for (const id of [
    'script-contracts',
    'merge-group-unit-guards',
    'web-source-read-tests',
  ]) {
    assert.throws(
      () =>
        shardSourceGuards(
          [{ id, command: 'node first.mjs && node second.mjs' }],
          parseSourceGuardShard('1/8')
        ),
      /cannot shard compound/u
    );
  }
});

const ROOT = join(import.meta.dirname, '../..');

test('the real sharded CLI preserves the entire selected contract workload', () => {
  const list = args => {
    const child = spawnSync(
      process.execPath,
      ['scripts/lib/script-contract-affected.mjs', '--list', ...args],
      { cwd: ROOT, encoding: 'utf8' }
    );
    assert.equal(child.status, 0, child.stderr);
    return child.stdout.trim().split('\n').slice(1);
  };
  for (const changed of [
    'package.json',
    'apps/web/components/features/profile/ProfilePage.tsx',
  ]) {
    const selection = selectScriptContracts([changed], { root: ROOT });
    const parts = Array.from({ length: 8 }, (_, index) => {
      const shard = parseSourceGuardShard(`${index + 1}/8`);
      return [
        ...partitionSourceGuardEntries(selection.node, shard),
        ...partitionSourceGuardEntries(selection.vitest, shard),
      ];
    });
    assert.deepEqual(
      parts.flat().sort(),
      [...selection.node, ...selection.vitest].sort()
    );
    assert.deepEqual(list(['--shard=3/8', changed]), parts[2]);
  }
  for (const args of [
    ['--shard=9/8'],
    ['--shard=1/8', '--shard=2/8'],
    ['--shard='],
  ]) {
    const child = spawnSync(
      process.execPath,
      [
        'scripts/lib/script-contract-affected.mjs',
        '--list',
        'package.json',
        ...args,
      ],
      { cwd: ROOT, encoding: 'utf8' }
    );
    assert.notEqual(child.status, 0);
  }
});

test('immutable base routing cannot accept a mutable branch or change with origin/main', () => {
  assert.equal(parseSourceGuardBase(undefined), undefined);
  for (const base of [
    '',
    'main',
    'origin/main',
    'a'.repeat(39),
    `${'a'.repeat(40)}; false`,
  ]) {
    assert.throws(
      () => parseSourceGuardBase(base),
      /Invalid source guard base/u
    );
  }
  const root = mkdtempSync(join(tmpdir(), 'source-shard-base-'));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'source-shard-test');
    git('config', 'user.email', 'source-shard@example.test');
    mkdirSync(join(root, 'canon'));
    writeFileSync(join(root, 'canon/invariants.jsonl'), '');
    writeFileSync(join(root, 'data.txt'), 'pinned base\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    git('switch', '-qc', 'feature');
    writeFileSync(join(root, 'feature.txt'), 'feature\n');
    git('add', '.');
    git('commit', '-qm', 'feature');
    const head = git('rev-parse', 'HEAD');
    // A mutable base already containing this source commit reports no delta.
    git('update-ref', 'refs/remotes/origin/main', head);
    const previousEvent = process.env.GITHUB_EVENT_NAME;
    const previousBase = process.env.GITHUB_BASE_REF;
    try {
      process.env.GITHUB_EVENT_NAME = 'pull_request';
      process.env.GITHUB_BASE_REF = 'main';
      assert.deepEqual(listAllChangedFiles(root), []);
      assert.deepEqual(listAllChangedFiles(root, base), ['feature.txt']);
      assert.throws(
        () => listAllChangedFiles(root, 'origin/main'),
        /Invalid source guard base/u
      );
    } finally {
      if (previousEvent === undefined) delete process.env.GITHUB_EVENT_NAME;
      else process.env.GITHUB_EVENT_NAME = previousEvent;
      if (previousBase === undefined) delete process.env.GITHUB_BASE_REF;
      else process.env.GITHUB_BASE_REF = previousBase;
    }
    // Execute the real merged guard's setup, stopping before its expensive
    // command pool. A pinned commit must never fetch/merge a moving branch.
    git('switch', '-q', 'main');
    writeFileSync(join(root, 'data.txt'), 'advanced base\n');
    git('add', '.');
    git('commit', '-qm', 'advance');
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
    git('switch', '-q', 'feature');
    const command = SOURCE_GUARDS.find(
      guard => guard.id === 'merged-with-base-invariants'
    ).command;
    const body = command.slice("bash -c '".length, -1).replaceAll("'\\''", "'");
    const setup = body.slice(0, body.indexOf(';\ncat >'));
    const proof = join(root, 'proof.txt');
    const run = trusted =>
      spawnSync('bash', ['-c', `${setup}; cat data.txt > "$PROOF_FILE"`], {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          SOURCE_GUARD_TRUSTED_REF: trusted,
          PROOF_FILE: proof,
        },
      });
    const pinned = run(base);
    assert.equal(pinned.status, 0, pinned.stdout + pinned.stderr);
    assert.equal(readFileSync(proof, 'utf8'), 'pinned base\n');
    for (const invalid of ['origin/main', 'f'.repeat(40)]) {
      const result = run(invalid);
      assert.notEqual(result.status, 0, result.stdout + result.stderr);
    }
    assert.equal(git('rev-parse', 'HEAD'), head);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
