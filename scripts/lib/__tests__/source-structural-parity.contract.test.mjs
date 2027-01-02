import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const { load } = createRequire(import.meta.url)('js-yaml');
const root = resolve(import.meta.dirname, '../../..');
const read = path => load(readFileSync(join(root, path), 'utf8'));
const source = read('.github/workflows/source-validation.yml');
const ci = read('.github/workflows/ci.yml');
const unit = source.jobs.unit;
const rows = unit.strategy.matrix.include.filter(
  row => row.parity_group === 'structural'
);
const step = name => {
  const found = unit.steps.find(entry => entry.name === name);
  assert.ok(found, name);
  return found;
};
const RUN = 'Run structural ci-fast lane on the merged tree';
const MERGE = 'Merge the live base for structural parity';
const SETUP = "Set up with the branch's own actions";
const JUDGE = "Judge the merged tree's actions";
const RESTORE = "Put the branch's own actions back before cleanup";
const ACTION = '.github/actions/setup-playwright/action.yml';

test('source fans out the queue structural command pool without changing its filters', () => {
  const queue = ci.jobs['ci-fast-remaining-shards'];
  assert.deepEqual(
    rows.map(row => row.parity_shard),
    Array.from({ length: 8 }, (_, index) => `${index + 1}/8`)
  );
  assert.equal(queue.env.CI_FAST_STRUCTURAL_SHARD, '${{ matrix.shard }}/3');
  const run = step(RUN);
  assert.equal(run.env.CI_FAST_STRUCTURAL_SHARD, '${{ matrix.parity_shard }}');
  assert.equal(run.env.SHELLCHECK_OPTS, queue.env.SHELLCHECK_OPTS);
  const queueRun = queue.steps.find(
    entry => entry.name === 'Run structural ci-fast lane'
  );
  for (const key of ['CI_FAST_LANE_GROUP', 'CI_FAST_ONLY_STRUCTURAL'])
    assert.equal(run.env[key], queueRun.env[key], key);
  for (const key of [
    'CI_FAST_STRUCTURAL_PYTEST',
    'CI_FAST_STRUCTURAL_WEB',
    'CI_FAST_STRUCTURAL_LANES',
  ])
    assert.equal(run.env[key], queue.env[key], key);
  assert.match(run.run, /node scripts\/ci-fast-lanes\.mjs/);
  assert.match(run.run, /CI_PRODUCT_LANES=/);
  assert.match(run.run, /:scripts\/lib\/product-lane-classifier\.mjs/);
});

test('the exact-head remaining twin and merged structural shards both gate PR Ready', () => {
  const index = name => unit.steps.findIndex(entry => entry.name === name);
  const twin = index('Run remaining lane parity');
  const merge = index(MERGE);
  assert.ok(twin >= 0 && merge > twin);
  assert.equal(unit.steps[twin].env.CI_FAST_SKIP_STRUCTURAL, 'true');
  assert.match(unit.steps[twin].if, /matrix\.parity_group == 'remaining'/);
  assert.match(step(MERGE).if, /matrix\.parity_group == 'structural'/);
  assert.ok(source.jobs.ready.needs.includes('unit'));
  const own = unit.steps
    .map((entry, at) => ({ entry, at }))
    .filter(({ entry }) =>
      String(entry.if ?? '').includes('steps.structural-merge.outputs.run')
    );
  assert.equal(own.length, 9);
  for (const { entry, at } of own) {
    assert.ok(at > merge, entry.name);
    assert.match(String(entry.if), /matrix\.parity_group == 'structural'/);
  }
  // Scripts-only diffs skip the twin but not the structural lane.
  assert.doesNotMatch(String(step(MERGE).if), /outputs\.remaining/);
  assert.equal(unit.strategy['fail-fast'], true);
});

function fixture(t, { base, pr }) {
  const dir = mkdtempSync(join(tmpdir(), 'structural-parity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd, ...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const origin = join(dir, 'origin');
  const commit = (files, message) => {
    for (const [path, body] of Object.entries(files))
      writeFileSync(join(origin, path), body);
    git(origin, 'add', '-A');
    git(
      origin,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      message
    );
    return git(origin, 'rev-parse', 'HEAD');
  };
  execFileSync('git', ['init', '-q', '-b', 'main', origin]);
  mkdirSync(join(origin, 'scripts/ci'), { recursive: true });
  mkdirSync(join(origin, 'scripts/lib'), { recursive: true });
  mkdirSync(join(origin, dirname(ACTION)), { recursive: true });
  // The trusted base carries the selection policy this branch is testing.
  const policy = Object.fromEntries(
    ['scripts/ci/mq-parity-scope.mjs', 'scripts/lib/ci-repo-lanes.mjs'].map(
      path => [path, readFileSync(join(root, path), 'utf8')]
    )
  );
  commit(
    {
      ...policy,
      'shared.txt': 'start\n',
      'README.md': 'start\n',
      [ACTION]: 'one step\n',
    },
    'start'
  );
  git(origin, 'switch', '-qc', 'feature');
  const head = commit(pr, 'pr');
  git(origin, 'switch', '-q', 'main');
  const baseSha = commit(base, 'main moved');
  const work = join(dir, 'work');
  execFileSync('git', ['clone', '-q', '--branch', 'feature', origin, work]);
  const output = join(dir, 'output');
  writeFileSync(output, '');
  const result = spawnSync('bash', ['-c', step(MERGE).run], {
    cwd: work,
    encoding: 'utf8',
    env: {
      ...process.env,
      BASE_REF: 'main',
      BASE_SHA: baseSha,
      HEAD_SHA: head,
      RUNNER_TEMP: dir,
      GITHUB_OUTPUT: output,
    },
  });
  return {
    result,
    outputs: readFileSync(output, 'utf8'),
    work,
    show: path => git(work, 'show', `HEAD:${path}`),
    parents: () => git(work, 'rev-list', '--parents', '-n1', 'HEAD').split(' '),
    baseSha,
    head,
  };
}

test('a PR merges onto the live base before the structural lane runs', t => {
  const f = fixture(t, {
    base: { 'main-only.txt': 'from main\n' },
    pr: { 'feature.mjs': 'export {};\n' },
  });
  assert.equal(f.result.status, 0, f.result.stderr);
  assert.match(f.outputs, /^run=true$/m);
  assert.deepEqual(f.parents().slice(1), [f.head, f.baseSha]);
  assert.equal(f.show('main-only.txt'), 'from main');
});

test('a PR that conflicts with the live base fails before the queue sees it', t => {
  const f = fixture(t, {
    base: { 'shared.txt': 'main\n' },
    pr: { 'shared.txt': 'pr\n' },
  });
  assert.equal(f.result.status, 1);
  assert.match(
    f.result.stdout + f.result.stderr,
    /::error title=merge conflict with main::This PR conflicts with main in: shared\.txt/
  );
});

test('a markdown-only PR skips the lane the queue also skips', t => {
  const f = fixture(t, {
    base: { 'main-only.txt': 'from main\n' },
    pr: { 'README.md': 'docs\n' },
  });
  assert.equal(f.result.status, 0, f.result.stderr);
  assert.match(f.outputs, /^run=false$/m);
  assert.equal(f.parents()[0], f.head);
});

test('a setup action that changed on main cannot break cleanup on an older branch', t => {
  // GitHub's runner reads a local action's file again at cleanup and fails on
  // a different number of steps, as #29973 did to every branch without it.
  const added = '.github/actions/setup-playwright/new-on-main.txt';
  const f = fixture(t, {
    base: { [ACTION]: 'one step\ntwo steps\n', [added]: 'main\n' },
    pr: { 'feature.mjs': 'export {};\n' },
  });
  assert.equal(f.result.status, 0, f.result.stderr);
  const action = () => readFileSync(join(f.work, ACTION), 'utf8');
  const run = script => {
    const result = spawnSync('bash', ['-ec', script], {
      cwd: f.work,
      encoding: 'utf8',
      env: { ...process.env, HEAD_SHA: f.head },
    });
    assert.equal(result.status, 0, result.stderr);
  };
  // Both setups read the branch's own actions.
  run(step(SETUP).run);
  assert.equal(action(), 'one step\n');
  assert.equal(existsSync(join(f.work, added)), false);

  // The lane judges the merged tree.
  run(step(JUDGE).run);
  assert.equal(action(), 'one step\ntwo steps\n');
  assert.equal(existsSync(join(f.work, added)), true);

  // Cleanup reads what the setups read, even after a failed lane.
  run(step(RESTORE).run);
  assert.equal(action(), 'one step\n');
  assert.match(step(RESTORE).if, / && always\(\) && /);
  const order = [
    MERGE,
    SETUP,
    'Reuse prepared workspace on the merged tree',
    'Setup Node.js and pnpm on the merged tree',
    'Setup Playwright on the merged tree',
    JUDGE,
    RUN,
    RESTORE,
  ].map(name => unit.steps.findIndex(entry => entry.name === name));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b)
  );
});
