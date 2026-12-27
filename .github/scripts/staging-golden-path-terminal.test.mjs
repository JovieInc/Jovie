import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const sha = 'd79674db0f3ce591ca06dbe3162e7e574fb1d299';

function terminalScript() {
  const workflow = readFileSync(
    new URL('../workflows/staging-controller.yml', import.meta.url),
    'utf8'
  );
  return workflow
    .slice(workflow.indexOf('  staging-result:'))
    .split('        run: |\n')[1]
    .split('      - uses:')[0]
    .split('\n')
    .map(line => line.slice(10))
    .join('\n')
    .replace(/\$\{\{ [^}]+ \}\}/g, '1');
}

function runTerminal(gate, release = 'success') {
  const root = mkdtempSync(join(tmpdir(), 'staging-gp-terminal-'));
  try {
    const output = join(root, 'output');
    writeFileSync(output, '');
    const env = {
      ...process.env,
      RUNNER_TEMP: root,
      GITHUB_OUTPUT: output,
      REPOSITORY: 'JovieInc/Jovie',
      SOURCE_CI_RUN_ID: '36765305437',
      SOURCE_CI_RUN_ATTEMPT: '2',
      GITHUB_RUN_ID: '36765368027',
      GITHUB_RUN_ATTEMPT: '1',
      AUTHORIZATION_RESULT: 'success',
      AUTHORIZATION_OUTCOME: 'proceed',
      EXACT_SHA: sha,
      RELEASE_RESULT: release,
      STAGING_ELIGIBLE: 'true',
      STAGING_DEPLOYED: 'true',
      STAGING_STATE: 'current',
    };
    if (gate !== undefined) env.GOLDEN_PATH_DECISION = gate;
    const result = spawnSync('bash', ['-c', terminalScript()], {
      encoding: 'utf8',
      env,
    });
    return {
      status: result.status,
      stdout: result.stdout,
      output: readFileSync(output, 'utf8'),
      completed: existsSync(join(root, 'staging-completion.json')),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a measured pass deploys and finishes green', () => {
  const run = runTerminal('pass');
  assert.equal(run.status, 0);
  assert.match(run.output, /^outcome=deployed$/m);
  assert.equal(run.completed, true);
});

// 2026-12-27 a8cca5af71: the walk failed at claim-checkout, staging finished
// green with a warning, and production found out six minutes into a release.
test('a deployed build whose walk did not pass finishes red and names it', () => {
  for (const gate of ['uncommissioned', 'bypass']) {
    // The walk job is red, so the called release workflow is red too.
    const run = runTerminal(gate, 'failure');
    assert.equal(run.status, 1, `gate=${gate}`);
    assert.match(run.stdout, /::error title=Staging walk did not pass::/);
    assert.doesNotMatch(run.stdout, /Staging mutation failed/);
    // Merge-to-staging time is still measured for a build staging serves.
    assert.match(run.output, /^outcome=deployed$/m);
    assert.equal(run.completed, false, 'no completion for production to bind');
  }
});

test('a superseded Golden Path decision finishes as superseded', () => {
  const run = runTerminal('superseded');
  assert.equal(run.status, 0);
  assert.match(run.output, /^outcome=superseded$/m);
});

test('a blocked Golden Path decision holds staging with a repair pointer', () => {
  const run = runTerminal('blocked');
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Golden Path walk did not pass on staging\.jov\.ie/);
  assert.equal(run.output, '');
});

test('missing and unknown decisions never masquerade as admission', () => {
  for (const gate of ['', undefined, 'passed', 'future-mode']) {
    const run = runTerminal(gate);
    assert.equal(run.status, 1);
    assert.equal(run.output, '');
  }
});
