import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

// GitHub runs main's workflow on every pull request, but checks out the
// branch. #30014 added a step whose script older branches lack, and each of
// them went red (Dec 27, 2026).
const { load } = createRequire(import.meta.url)('js-yaml');
const workflow = load(
  readFileSync(
    resolve(
      import.meta.dirname,
      '../../../.github/workflows/source-validation.yml'
    ),
    'utf8'
  )
);
const SCRIPT = 'scripts/ci/check-vercel-build-inputs.sh';
const step = Object.values(workflow.jobs)
  .flatMap(job => job.steps ?? [])
  .find(entry => entry.run?.includes(SCRIPT));

/** Run the real step on a branch whose base and head do or don't have the
 * script. The stand-in script always fails, so a skip cannot look like a pass.
 * @param {import('node:test').TestContext} t
 * @param {{ base: boolean, head: boolean }} has
 */
function run(t, has) {
  const root = mkdtempSync(join(tmpdir(), 'older-branch-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args],
      {
        cwd: root,
        encoding: 'utf8',
      }
    ).trim();
  const write = () => {
    mkdirSync(join(root, 'scripts/ci'), { recursive: true });
    writeFileSync(join(root, SCRIPT), 'echo ran the check; exit 3\n');
  };
  git('init', '-q');
  if (has.base) write();
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  if (has.head) write();
  else rmSync(join(root, SCRIPT), { force: true });
  return spawnSync('bash', ['-ec', step.run], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, BASE_SHA: base },
  });
}

test('a branch older than the packaging check passes with a notice', t => {
  const result = run(t, { base: false, head: false });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /::notice::This branch is older than/u);
});

test('every branch that has the check runs it', t => {
  for (const base of [true, false]) {
    const result = run(t, { base, head: true });
    assert.equal(result.status, 3);
    assert.match(result.stdout, /ran the check/u);
  }
});

test('deleting the check fails', t => {
  assert.notEqual(run(t, { base: true, head: false }).status, 0);
});
