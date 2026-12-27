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
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { validateWorkflowReferences } from '../../verify-workflow-references.mjs';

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

function fixture(t, { base, pr, start = {}, beforeMerge = _work => {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'structural-parity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd, ...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const origin = join(dir, 'origin');
  const commit = (files, message) => {
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(origin, path)), { recursive: true });
      writeFileSync(join(origin, path), body);
    }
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
  // The trusted base carries the selection policy this branch is testing.
  const policy = Object.fromEntries(
    ['scripts/ci/mq-parity-scope.mjs', 'scripts/lib/ci-repo-lanes.mjs'].map(
      path => [path, readFileSync(join(root, path), 'utf8')]
    )
  );
  commit(
    { ...policy, 'shared.txt': 'start\n', 'README.md': 'start\n', ...start },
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
  const run = script =>
    spawnSync('bash', ['-c', script], {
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
  beforeMerge(work);
  const result = run(step(MERGE).run);
  return {
    result,
    run,
    work,
    git: (...args) => git(work, ...args),
    outputs: readFileSync(output, 'utf8'),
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

const composite = (...uses) =>
  `runs:\n  using: composite\n  steps:\n${uses.map(use => `    - uses: ${use}\n`).join('')}`;
const ACTIONS = {
  '.gitignore': 'tmp/\n',
  '.github/actions/setup-node-pnpm/action.yml': composite('remote/node@v1'),
  '.github/actions/setup-playwright/action.yml': composite('remote/cache@v1'),
  ...Object.fromEntries(
    ['source-guard-action-snapshot.mjs', 'source-action-contract.mjs'].map(
      name => [
        `scripts/lib/${name}`,
        readFileSync(join(root, 'scripts/lib', name), 'utf8'),
      ]
    )
  ),
};
// Main gives a setup one more step, which is itself a new local action.
const MOVED_ACTIONS = {
  '.github/actions/setup-playwright/action.yml': composite(
    'remote/cache@v1',
    './.github/actions/added'
  ),
  '.github/actions/added/action.yml': composite('remote/added@v1'),
};
const remaining = unit.steps.filter(entry =>
  String(entry.if ?? '').includes("matrix.parity_group == 'remaining'")
);
const mergeAt = remaining.findIndex(entry => entry.name === MERGE);

/** The runner reads a local action's file at setup and again at cleanup. */
function register(work, uses, registered) {
  const manifest = join(work, uses, 'action.yml');
  const body = readFileSync(manifest, 'utf8');
  registered.push({ manifest, uses, body });
  for (const child of load(body).runs.steps)
    if (child.uses?.startsWith('./')) register(work, child.uses, registered);
}

test('job cleanup finds every local action exactly as its setup step ran it', t => {
  const registered = [];
  const f = fixture(t, {
    start: ACTIONS,
    base: MOVED_ACTIONS,
    pr: { 'feature.mjs': 'export {};\n' },
    beforeMerge: work => {
      for (const entry of remaining.slice(0, mergeAt))
        if (entry.uses?.startsWith('./'))
          register(work, entry.uses, registered);
    },
  });
  assert.equal(f.result.status, 0, f.result.stderr);
  const before = registered.length;
  assert.ok(before >= 2, 'the head setups run before the merge');
  for (const entry of remaining.slice(mergeAt + 1)) {
    if (entry.uses?.startsWith('./')) register(f.work, entry.uses, registered);
    else if (/git reset|source-guard-action-snapshot/.test(entry.run ?? '')) {
      const result = f.run(entry.run);
      assert.equal(result.status, 0, result.stderr);
    }
  }
  assert.ok(
    registered
      .slice(before)
      .some(({ body }) => body.includes('remote/added@v1')),
    'the merged setups run the merged actions'
  );
  for (const { manifest, uses, body } of registered)
    assert.equal(readFileSync(manifest, 'utf8'), body, uses);
  assert.equal(f.git('rev-parse', 'HEAD'), f.head);
  assert.equal(f.git('status', '--porcelain'), '');
});

test('the source head comes back even when the merge conflicts or the lane fails', t => {
  const restore = step('Restore exact source head after structural parity');
  assert.match(restore.if, / && always\(\) && /);
  assert.doesNotMatch(restore.if, /\|\|/);
  assert.equal(remaining.at(-1), restore);
  const f = fixture(t, {
    base: { 'shared.txt': 'main\n' },
    pr: { 'shared.txt': 'pr\n' },
  });
  assert.equal(f.result.status, 1);
  assert.match(f.outputs, /^run=true$/m);
  const result = f.run(restore.run);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.git('rev-parse', 'HEAD'), f.head);
  assert.equal(f.git('status', '--porcelain'), '');
});

test('the reference check refuses a structural setup without its own snapshot', t => {
  const workflow = '.github/workflows/source-validation.yml';
  const text = readFileSync(join(root, workflow), 'utf8');
  const generated = source => {
    const dir = mkdtempSync(join(tmpdir(), 'structural-references-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, dirname(workflow)), { recursive: true });
    cpSync(join(root, '.github/actions'), join(dir, '.github/actions'), {
      recursive: true,
    });
    mkdirSync(join(dir, 'scripts/lib'), { recursive: true });
    writeFileSync(
      join(dir, 'scripts/lib/source-guard-action-snapshot.mjs'),
      ACTIONS['scripts/lib/source-guard-action-snapshot.mjs']
    );
    writeFileSync(join(dir, workflow), source);
    return validateWorkflowReferences(dir).filter(error =>
      error.includes('generated action')
    );
  };
  assert.deepEqual(generated(text), []);
  for (const [from, to] of [
    ['id: structural-actions', 'id: other-actions'],
    ['id: structural-merge', 'id: other-merge'],
    [
      "          save_package_cache: 'false'\n      - name: Setup Playwright on",
      "          save_package_cache: 'true'\n      - name: Setup Playwright on",
    ],
  ]) {
    const broken = text.replace(from, to);
    assert.ok(broken !== text, from);
    assert.notDeepEqual(generated(broken), [], from);
  }
});
