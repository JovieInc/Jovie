import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const { load } = createRequire(import.meta.url)('js-yaml');
const root = resolve(import.meta.dirname, '../../..');
const read = path => load(readFileSync(join(root, path), 'utf8'));
const source = read('.github/workflows/source-validation.yml');
const ci = read('.github/workflows/ci.yml');
const unit = source.jobs.unit;
const rows = unit.strategy.matrix.include.filter(
  row => row.parity_group === 'remaining'
);
const step = name => {
  const found = unit.steps.find(entry => entry.name === name);
  assert.ok(found, name);
  return found;
};
const RUN = 'Run structural ci-fast lane on the merged tree';
const MERGE = 'Merge the live base for structural parity';

test('each structural parity row runs the queue shard it mirrors', () => {
  const queue = ci.jobs['ci-fast-remaining-shards'];
  assert.deepEqual(
    rows.map(row => row.parity_shard),
    queue.strategy.matrix.shard.map(shard => `${shard}/3`)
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

test('the exact-head remaining twin runs before the merge, structural after it', () => {
  const index = name => unit.steps.findIndex(entry => entry.name === name);
  const twin = index('Run remaining lane parity');
  const merge = index(MERGE);
  assert.ok(twin >= 0 && merge > twin);
  assert.equal(unit.steps[twin].env.CI_FAST_SKIP_STRUCTURAL, 'true');
  const own = unit.steps
    .map((entry, at) => ({ entry, at }))
    .filter(({ entry }) =>
      String(entry.if ?? '').includes('steps.structural-merge.outputs.run')
    );
  assert.equal(own.length, 7);
  for (const { entry, at } of own) {
    assert.ok(at > merge, entry.name);
    assert.match(String(entry.if), /matrix\.parity_group == 'remaining'/);
  }
  // Scripts-only diffs skip the twin but not the structural lane.
  assert.doesNotMatch(String(step(MERGE).if), /outputs\.remaining/);
  assert.equal(unit.strategy['fail-fast'], true);
});

function fixture(t, { base, pr, actions = false }) {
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
  // The trusted base carries the selection policy this branch is testing.
  const policy = Object.fromEntries(
    ['scripts/ci/mq-parity-scope.mjs', 'scripts/lib/ci-repo-lanes.mjs'].map(
      path => [path, readFileSync(join(root, path), 'utf8')]
    )
  );
  // The real setup actions, for the cleanup proof below.
  if (actions) {
    cpSync(join(root, '.github/actions'), join(origin, '.github/actions'), {
      recursive: true,
    });
    writeFileSync(join(origin, '.gitignore'), '/tmp\n');
    for (const name of [
      'source-guard-action-snapshot.mjs',
      'source-action-contract.mjs',
    ])
      cpSync(
        join(root, 'scripts/lib', name),
        join(origin, 'scripts/lib', name)
      );
  }
  commit(
    { ...policy, 'shared.txt': 'start\n', 'README.md': 'start\n' },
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
  const action = '.github/actions/setup-playwright/action.yml';
  const older = readFileSync(join(root, action), 'utf8');
  const newer = `${older.trimEnd()}\n\n    - name: Step added on main\n      shell: bash\n      run: 'true'\n`;
  const f = fixture(t, {
    actions: true,
    base: { [action]: newer },
    pr: { 'feature.mjs': 'export {};\n' },
  });
  assert.equal(f.result.status, 0, f.result.stderr);
  const file = path => readFileSync(join(f.work, path), 'utf8');
  const run = name => {
    const result = spawnSync('bash', ['-ec', step(name).run], {
      cwd: f.work,
      encoding: 'utf8',
      env: { ...process.env, HEAD_SHA: f.head },
    });
    assert.equal(result.status, 0, result.stderr);
  };
  const steps = text => load(text).runs.steps.length;
  const copy = 'tmp/source-guard-actions/setup-playwright/action.yml';

  run('Keep a copy of the merged setup actions');
  assert.equal(steps(file(copy)), steps(newer));
  run("Put the branch's own files back before cleanup");
  assert.equal(file(action), older);
  assert.equal(steps(file(copy)), steps(newer));

  const at = name => unit.steps.findIndex(entry => entry.name === name);
  const local = unit.steps
    .slice(at(MERGE), at("Put the branch's own files back before cleanup"))
    .map(entry => entry.uses)
    .filter(uses => uses?.startsWith('./'));
  assert.deepEqual(local, [
    './tmp/source-guard-actions/setup-node-pnpm',
    './tmp/source-guard-actions/setup-playwright',
  ]);
  assert.match(
    step("Put the branch's own files back before cleanup").if,
    /^always\(\)/
  );
});
