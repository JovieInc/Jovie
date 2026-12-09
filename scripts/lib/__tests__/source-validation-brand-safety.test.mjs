import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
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

const root = resolve(import.meta.dirname, '../../..');
const { load } = createRequire(import.meta.url)('js-yaml');
/** @type {any} */
const workflow = load(
  readFileSync(join(root, '.github/workflows/source-validation.yml'), 'utf8')
);
const lane = workflow.jobs.deterministic;
const step = lane.steps.find(
  (/** @type {any} */ candidate) =>
    candidate.name === 'Run deterministic brand safety scan'
);
const scrubber = 'scripts/brand-scrub.py';
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
);

test('PR Ready requires the workflow lane that runs brand safety', () => {
  assert.ok(workflow.on.pull_request);
  assert.ok(lane.strategy.matrix.lane.includes('workflows'));
  assert.ok(workflow.jobs.ready.needs.includes('deterministic'));
  assert.equal(step.if, "matrix.lane == 'workflows'");
  assert.equal(step['continue-on-error'], undefined);
});

/** @type {Array<[string, number, RegExp]>} */
const scenarios = [
  ['# Release notes\n', 0, /brand-scrub: OK/],
  ['# DistroKid benchmark\n', 1, /brand-scrub: 1 violation\(s\) found/],
];

for (const [document, expectedStatus, expectedMessage] of scenarios) {
  test(`the trusted scrubber returns ${expectedStatus} for ${document.trim()}`, t => {
    const fixture = mkdtempSync(join(tmpdir(), 'pr-brand-safety-'));
    t.after(() => {
      // The Git fixture must be removed even when an assertion fails.
      rmSync(fixture, { recursive: true, force: true });
    });
    const work = join(fixture, 'work');
    const runnerTemp = join(fixture, 'runner-temp');
    mkdirSync(join(work, 'scripts'), { recursive: true });
    mkdirSync(runnerTemp);
    const git = (/** @type {string[]} */ ...args) =>
      execFileSync('git', args, { cwd: work, env, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    copyFileSync(join(root, scrubber), join(work, scrubber));
    git('add', '.');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', '-qc', 'pr');
    writeFileSync(join(work, 'release notes.md'), document);
    writeFileSync(join(work, scrubber), 'raise SystemExit(0)\n');
    git('add', '.');
    git('commit', '-qm', 'PR changes');

    const result = spawnSync('bash', ['-c', step.run], {
      cwd: work,
      encoding: 'utf8',
      env: { ...env, BASE_REF: 'main', RUNNER_TEMP: runnerTemp },
    });
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expectedStatus, output);
    assert.match(output, expectedMessage);
  });
}
