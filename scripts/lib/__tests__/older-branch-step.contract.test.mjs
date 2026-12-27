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
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

// GitHub runs main's workflow on every pull request, but checks out the
// branch. #30014 and #29973 each added a step whose script older branches
// lack, and those branches went red (Dec 27, 2026).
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
const steps = Object.values(workflow.jobs).flatMap(job => job.steps ?? []);
const CHECKS = {
  'the packaging check': {
    script: 'scripts/ci/check-vercel-build-inputs.sh',
    body: 'echo ran the check; exit 3\n',
  },
  'the signup walk': {
    script: 'apps/web/tests/e2e/signup/ratchet.mjs',
    body: "console.log('ran the check'); process.exit(3);\n",
  },
};

/** Run the real step on a branch whose base and head do or don't have the
 * script. The stand-in script always fails, so a skip cannot look like a pass.
 * @param {import('node:test').TestContext} t
 * @param {{ script: string, body: string }} check
 * @param {{ base: boolean, head: boolean }} has
 */
function run(t, check, has) {
  const step = steps.find(entry => entry.run?.includes(check.script));
  assert.ok(step, `${check.script} runs in source-validation.yml`);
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
    mkdirSync(join(root, dirname(check.script)), { recursive: true });
    writeFileSync(join(root, check.script), check.body);
  };
  git('init', '-q');
  if (has.base) write();
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  if (has.head) write();
  else rmSync(join(root, check.script), { force: true });
  // A committed signup change, so the walk applies to this branch.
  mkdirSync(join(root, 'apps/web/app/signup'), { recursive: true });
  writeFileSync(join(root, 'apps/web/app/signup/page.tsx'), 'changed\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'branch');
  const output = join(root, 'github-output');
  writeFileSync(output, '');
  const result = spawnSync('bash', ['-ec', step.run], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, BASE_SHA: base, GITHUB_OUTPUT: output },
  });
  return { ...result, output: readFileSync(output, 'utf8') };
}

for (const [name, check] of Object.entries(CHECKS)) {
  test(`a branch older than ${name} passes with a notice`, t => {
    const result = run(t, check, { base: false, head: false });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /::notice::This branch is older than/u);
    assert.doesNotMatch(result.output, /walk=true/u);
  });

  test(`every branch that has ${name} runs it`, t => {
    for (const base of [true, false]) {
      const result = run(t, check, { base, head: true });
      assert.equal(result.status, 3, result.stderr);
      assert.match(result.stdout, /ran the check/u);
    }
  });

  test(`deleting ${name} fails`, t => {
    assert.notEqual(run(t, check, { base: true, head: false }).status, 0);
  });
}
