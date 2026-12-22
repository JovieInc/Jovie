import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

function runTerminal(gate) {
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
      RELEASE_RESULT: 'success',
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
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a measured pass, audited bypass or uncommissioned admission deploys', () => {
  for (const gate of ['pass', 'uncommissioned', 'bypass']) {
    const run = runTerminal(gate);
    assert.equal(run.status, 0, `gate=${gate}`);
    assert.match(run.output, /^outcome=deployed$/m);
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
