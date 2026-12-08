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
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { RECEIPT_SCHEMA } from './live.mjs';

const runner = fileURLToPath(new URL('./live-outcome.mjs', import.meta.url));
const DAY_MS = 24 * 60 * 60 * 1000;

/** @param {import('node:test').TestContext} t
 * @param {{runToday?: string, evalStepOutcome?: string, receipt?: unknown}} options
 */
function runOutcome(
  t,
  { runToday = 'false', evalStepOutcome = 'skipped', receipt = undefined }
) {
  const temp = mkdtempSync(join(tmpdir(), 'live-eval-outcome-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const output = join(temp, 'output');
  if (receipt !== undefined) {
    mkdirSync(join(temp, 'skill-evals'));
    const file =
      runToday === 'false'
        ? 'skill-evals/previous.json'
        : 'skill-evals/receipts.json';
    writeFileSync(join(temp, file), JSON.stringify(receipt));
  }
  const result = spawnSync(process.execPath, [runner], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_OUTPUT: output,
      RUNNER_TEMP: temp,
      RUN_TODAY: runToday,
      EVAL_STEP_OUTCOME: evalStepOutcome,
    },
  });
  assert.equal(result.stderr, '');
  return {
    status: result.status,
    output: readFileSync(output, 'utf8'),
    log: result.stdout,
  };
}

function receipt(daysAgo, verdict = 'earns-its-place') {
  return {
    schema: RECEIPT_SCHEMA,
    ranAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
    results: [{ id: 'task' }],
    verdict,
  };
}

test('an off-day skip with a receipt six days old fails', t => {
  const result = runOutcome(t, { receipt: receipt(6) });
  assert.equal(result.status, 1);
  assert.equal(
    result.output,
    'outcome=skipped-overdue\nremediation_qualified=false\n'
  );
  assert.match(result.log, /::error/);
});

test('an off-day skip with a recent execution is green but does not prove recovery', t => {
  const result = runOutcome(t, { receipt: [receipt(5, 'no-lift')] });
  assert.equal(result.status, 0);
  assert.equal(
    result.output,
    'outcome=skipped-not-due\nremediation_qualified=false\n'
  );
  assert.match(result.log, /::notice/);
});

test('an off-day skip without a receipt fails', t => {
  const result = runOutcome(t, {});
  assert.equal(result.status, 1);
  assert.match(result.output, /outcome=skipped-overdue/);
});

test('a skipped scheduled eval cannot use an existing receipt to pass', t => {
  const result = runOutcome(t, { runToday: 'true', receipt: receipt(0) });
  assert.equal(result.status, 1);
  assert.match(result.output, /outcome=not-run/);
});

test('a scheduled eval without a receipt or with zero tasks fails', t => {
  for (const invalid of [undefined, [], { ...receipt(0), results: [] }]) {
    const result = runOutcome(t, {
      runToday: 'true',
      evalStepOutcome: 'success',
      receipt: invalid,
    });
    assert.equal(result.status, 1);
    assert.match(result.output, /outcome=not-run/);
  }
});

test('an executed eval reports its verdict and only green proves recovery', t => {
  for (const { verdict, status } of [
    { verdict: 'earns-its-place', status: 0 },
    { verdict: 'failing', status: 1 },
  ]) {
    const result = runOutcome(t, {
      runToday: 'true',
      evalStepOutcome: status === 0 ? 'success' : 'failure',
      receipt: receipt(0, verdict),
    });
    assert.equal(result.status, status);
    assert.equal(
      result.output,
      `outcome=executed\nremediation_qualified=${status === 0}\n`
    );
  }
});
