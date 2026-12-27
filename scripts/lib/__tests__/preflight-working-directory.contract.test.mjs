import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  buildPreflightEnv,
  deriveSteps,
  JOB_ID,
  main,
  WORKFLOW_PATH,
} from '../../preflight.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const root = resolve(import.meta.dirname, '../../..');
const env = { ...buildPreflightEnv(), JOVIE_PREFLIGHT_LEDGER: 'off' };

/** Run the gate on a fixture repository; each step records where it ran. */
async function gate(t, workflow) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'pf-directory-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init', '-q', '-b', 'main');
  mkdirSync(join(cwd, 'apps/web'), { recursive: true });
  mkdirSync(join(cwd, 'packages/ui'), { recursive: true });
  writeFileSync(join(cwd, 'fixture.yml'), workflow);
  git('add', '.');
  git(
    '-c',
    'user.name=Preflight fixture',
    '-c',
    'user.email=fixture@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture'
  );
  const lines = [];
  const code = await main({
    argv: ['--workflow', 'fixture.yml'],
    cwd,
    env,
    log: line => lines.push(line),
  });
  return { cwd, code, output: lines.join('\n') };
}

test('each step runs from its own directory, then the job default, then the root', async t => {
  const result = await gate(
    t,
    `jobs:
  ${JOB_ID}:
    defaults:
      run:
        working-directory: packages/ui
    steps:
      - name: Own directory
        working-directory: apps/web
        run: |
          pwd -P > ran-here
          test -f ran-here
      - name: Job default
        run: pwd -P > ran-here
  unit:
    steps:
      - name: Another job
        id: source_guard_merge
        run: pwd -P > ran-here
      - name: Last guard step
        id: source_guard_proof
        run: 'true'
`
  );
  assert.equal(result.code, 0, result.output);
  for (const directory of ['apps/web', 'packages/ui', '.'])
    assert.equal(
      readFileSync(join(result.cwd, directory, 'ran-here'), 'utf8').trim(),
      join(result.cwd, directory)
    );
});

test('a step whose directory is missing fails instead of running elsewhere', async t => {
  const result = await gate(
    t,
    `jobs:
  ${JOB_ID}:
    steps:
      - name: Missing directory
        working-directory: apps/gone
        run: pwd -P > ran-here
`
  );
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /Missing directory/);
  assert.equal(existsSync(join(result.cwd, 'ran-here')), false);
});

test('a directory with no local value skips the step with its reason', async t => {
  const result = await gate(
    t,
    `jobs:
  ${JOB_ID}:
    steps:
      - name: Unknown directory
        working-directory: \${{ steps.scope.outputs.dir }}
        run: pwd -P > ran-here
`
  );
  assert.equal(result.code, 0, result.output);
  assert.match(
    result.output,
    /SKIPPED: Unknown directory \(needs CI context \(steps\.scope\.outputs\.dir\)\)/
  );
  assert.equal(existsSync(join(result.cwd, 'ran-here')), false);
});

test('every Source Validation step keeps the directory the workflow gives it', () => {
  const text = readFileSync(join(root, WORKFLOW_PATH), 'utf8');
  const planned = deriveSteps(text);
  const own = load(text).jobs[JOB_ID].steps.filter(
    step => step['working-directory']
  );
  assert.ok(own.length > 0);
  for (const step of own) {
    const directory = step['working-directory'];
    assert.equal(
      planned.find(item => item.name === step.name)?.directory,
      directory,
      step.name
    );
    assert.ok(existsSync(join(root, directory)), directory);
  }
});
