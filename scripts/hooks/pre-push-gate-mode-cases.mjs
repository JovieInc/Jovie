import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const gateScript = fileURLToPath(
  new URL('./pre-push-gate.sh', import.meta.url)
);

function runGate(args = [], env = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pre-push-mode-'));
  const hooks = path.join(root, 'scripts/hooks');
  const script = path.join(hooks, path.basename(gateScript));
  try {
    mkdirSync(hooks, { recursive: true });
    copyFileSync(gateScript, script);
    writeFileSync(path.join(hooks, 'resolve-repo-node.sh'), 'exit 0\n');
    writeFileSync(
      path.join(hooks, 'pr-size-local.mjs'),
      `console.log('pr-size/local');
if (process.env.FIXTURE_PR_SIZE_BLOCKED === '1') {
  console.error('No open PR found: counted against main.');
  process.exit(1);
}
`
    );
    writeFileSync(
      path.join(hooks, 'company-size-local.sh'),
      "echo 'company-size/local'\n"
    );

    return spawnSync('bash', [script, ...args], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
        ...env,
      },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const oversizedMergeGroup = {
  GITHUB_EVENT_NAME: 'merge_group',
  GITHUB_REF: 'refs/heads/gh-readonly-queue/main/pr-1-abc123',
  FIXTURE_PR_SIZE_BLOCKED: '1',
};

test('pre-push-gate.sh skips slow checks when JOVIE_SKIP_PRE_PUSH_GATE=1', () => {
  const source = readFileSync(gateScript, 'utf8');
  const top = source.split('\nrun_lint() {', 1)[0];
  const size = top.indexOf('node scripts/hooks/pr-size-local.mjs');
  const company = top.indexOf('bash scripts/hooks/company-size-local.sh');
  const skip = top.indexOf('if [[ "${JOVIE_SKIP_PRE_PUSH_GATE:-}" == "1" ]]');
  assert.ok(size >= 0 && company >= 0 && skip >= 0, top);
  assert.ok(size < skip && company < skip, 'size checks must precede the skip');

  const result = runGate(['lint'], { JOVIE_SKIP_PRE_PUSH_GATE: '1' });
  const output = `${result.stdout}\n${result.stderr}`;

  assert.equal(result.status, 0, output);
  assert.match(
    output,
    /^pr-size\/local\ncompany-size\/local\n.*skipped \(JOVIE_SKIP_PRE_PUSH_GATE=1\)/
  );
});

test('pre-push-gate.sh rejects unknown mode', () => {
  const result = runGate(['nope']);
  const output = `${result.stdout}\n${result.stderr}`;

  assert.equal(result.status, 2, output);
  assert.match(output, /usage: scripts\/hooks\/pre-push-gate\.sh/);
});

test('pre-push-gate.sh rejects unknown mode before size checks on a merge-group ref', () => {
  const result = runGate(['nope'], oversizedMergeGroup);

  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^usage: scripts\/hooks\/pre-push-gate\.sh/);
});

test('pre-push-gate.sh still blocks an oversized valid mode with the slow-check escape hatch', () => {
  const result = runGate(['lint'], {
    ...oversizedMergeGroup,
    JOVIE_SKIP_PRE_PUSH_GATE: '1',
  });

  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(result.stdout, 'pr-size/local\n');
  assert.match(result.stderr, /No open PR found: counted against main/);
});

test('pre-push-gate.sh refuses when nested inside a preflight', () => {
  const result = runGate([], { JOVIE_PREFLIGHT_DEPTH: '1' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /nested inside a preflight/);
});
