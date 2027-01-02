// Trust split for check-vercel-function-size (JOV-17682 follow-up).
// PR stage: Dependabot and fork PRs never pull preview env, whether or not the
// run holds a token. Merge-group stage: always measures and fails closed.
// Runs with plain node (no install), like check-vercel-function-size.test.mjs.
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
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';

const script = resolve('.github/scripts/ci/vercel-size-pr-applicability.sh');
const workflow = readFileSync(
  '.github/workflows/check-vercel-function-size.yml',
  'utf8'
);

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** A repo whose HEAD changes `changedPath` relative to origin/main. */
function repoWithChange(changedPath) {
  const root = mkdtempSync(resolve(tmpdir(), 'vercel-size-trust-'));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'ci@example.invalid');
  git(root, 'config', 'user.name', 'ci');
  writeFileSync(resolve(root, 'README.md'), 'base\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const target = resolve(root, changedPath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, 'change\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'change');
  return root;
}

const TRUSTED = {
  BASE_REF: 'main',
  HAS_VERCEL_TOKEN: 'true',
  PR_AUTHOR: 'itstimwhite',
  RUN_ACTOR: 'itstimwhite',
  HEAD_REPO: 'JovieInc/Jovie',
  BASE_REPO: 'JovieInc/Jovie',
};

function decide(overrides, changedPath = 'apps/web/app/page.tsx') {
  const root = repoWithChange(changedPath);
  const output = resolve(root, 'github-output');
  writeFileSync(output, '');
  try {
    const r = spawnSync('bash', [script], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        ...TRUSTED,
        ...overrides,
        GITHUB_OUTPUT: output,
      },
    });
    assert.equal(r.status, 0, r.stderr);
    const lines = readFileSync(output, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1, 'exactly one applicable= line');
    return { applicable: lines[0], log: r.stdout };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('trusted PR with a token measures a web change', () => {
  assert.equal(decide({}).applicable, 'applicable=true');
});

test('trusted PR that touches no deploy surface records a receipt', () => {
  const r = decide({}, 'docs/notes.md');
  assert.equal(r.applicable, 'applicable=false');
  assert.match(r.log, /No Vercel\/serverless surfaces changed/);
});

test('a change to this decision script is itself measured', () => {
  const r = decide({}, '.github/scripts/ci/vercel-size-pr-applicability.sh');
  assert.equal(r.applicable, 'applicable=true');
});

test('no token: skipped with a notice that the queue measures it', () => {
  const r = decide({ HAS_VERCEL_TOKEN: 'false' });
  assert.equal(r.applicable, 'applicable=false');
  assert.match(r.log, /::notice::Untrusted PR run \(no Vercel credential/);
  assert.match(r.log, /merge-group check-vercel-function-size job measures/);
});

test('Dependabot PR is skipped even when a token is present (404 case)', () => {
  const r = decide({
    PR_AUTHOR: 'dependabot[bot]',
    RUN_ACTOR: 'dependabot[bot]',
  });
  assert.equal(r.applicable, 'applicable=false');
  assert.match(r.log, /Dependabot PR/);
});

test('human push to a Dependabot PR is still skipped by PR author', () => {
  const r = decide({ PR_AUTHOR: 'dependabot[bot]', RUN_ACTOR: 'itstimwhite' });
  assert.equal(r.applicable, 'applicable=false');
});

test('run triggered by Dependabot is skipped by actor', () => {
  const r = decide({ PR_AUTHOR: 'itstimwhite', RUN_ACTOR: 'dependabot[bot]' });
  assert.equal(r.applicable, 'applicable=false');
});

test('fork PR is skipped even when a token is present', () => {
  const r = decide({ HEAD_REPO: 'someone/Jovie' });
  assert.equal(r.applicable, 'applicable=false');
  assert.match(r.log, /fork PR/);
});

test('unknown head repo fails toward skipping, never toward pulling', () => {
  assert.equal(decide({ HEAD_REPO: '' }).applicable, 'applicable=false');
});

test('missing BASE_REF or GITHUB_OUTPUT fails the step', () => {
  for (const drop of ['BASE_REF', 'GITHUB_OUTPUT']) {
    const env = {
      PATH: process.env.PATH,
      ...TRUSTED,
      GITHUB_OUTPUT: '/dev/null',
    };
    delete env[drop];
    const r = spawnSync('bash', [script], { encoding: 'utf8', env });
    assert.notEqual(r.status, 0, `${drop} missing must fail`);
  }
});

function jobBlock(name, next) {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `${name} job exists`);
  const end = next
    ? workflow.indexOf(`\n  ${next}:\n`, start)
    : workflow.length;
  assert.ok(end > start, `${name} job is bounded`);
  return workflow.slice(start, end);
}

function stepBlock(job, stepName) {
  const start = job.indexOf(`- name: ${stepName}\n`);
  assert.ok(start >= 0, `step ${stepName} exists`);
  const rest = job.slice(start + 1);
  const next = rest.search(/\n {6}- (?:name|uses):/);
  return next >= 0 ? rest.slice(0, next) : rest;
}

const mergeGroup = jobBlock('merge-group-size', 'source-size');
const source = jobBlock('source-size');

test('merge-group job has no skip path: pull and build always run', () => {
  assert.match(mergeGroup, /if: github\.event_name == 'merge_group'/);
  assert.doesNotMatch(mergeGroup, /applicable/);
  for (const step of [
    'Pull env (preview)',
    'Build and measure function sizes',
  ]) {
    assert.doesNotMatch(
      stepBlock(mergeGroup, step),
      /\n\s+if:/,
      `${step} is unconditional`
    );
  }
});

test('merge-group job fails closed when Vercel cannot be reached', () => {
  const pull = stepBlock(mergeGroup, 'Pull env (preview)');
  assert.match(pull, /set -euo pipefail/);
  assert.match(pull, /for i in 1 2 3; do/);
  assert.match(pull, /\[ "\$i" -eq 3 \] && exit 1/);
  const build = stepBlock(mergeGroup, 'Build and measure function sizes');
  assert.match(build, /set -euo pipefail/);
  assert.match(build, /\[ "\$i" -eq 3 \] && exit 1/);
  assert.match(build, /check-vercel-function-size\.mjs --require/);
});

test('PR job decides by the trust script and gates pull and build on it', () => {
  const surfaces = stepBlock(source, 'Detect deployment surfaces in diff');
  assert.match(
    surfaces,
    /run: bash \.github\/scripts\/ci\/vercel-size-pr-applicability\.sh/
  );
  for (const key of [
    'PR_AUTHOR',
    'RUN_ACTOR',
    'HEAD_REPO',
    'BASE_REPO',
    'HAS_VERCEL_TOKEN',
  ]) {
    assert.match(surfaces, new RegExp(`${key}:`), `${key} is passed`);
  }
  for (const step of [
    'Pull env (preview)',
    'Build and measure function sizes',
  ]) {
    assert.match(
      stepBlock(source, step),
      /if: steps\.surfaces\.outputs\.applicable == 'true'/,
      `${step} is gated`
    );
  }
});

test('both jobs report the same required context name', () => {
  assert.match(
    mergeGroup,
    /'check-vercel-function-size' \|\| 'check-vercel-function-size \(merge-group inactive\)'/
  );
  assert.match(
    source,
    /'check-vercel-function-size \(source inactive\)' \|\| 'check-vercel-function-size'/
  );
});
