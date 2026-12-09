import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { planRuns, RECEIPT_SCHEMA } from './live.mjs';

const maxRuns = 24;
const attempts = planRuns({ maxRuns }).runs / 2;
const passing = {
  schema: RECEIPT_SCHEMA,
  verdict: 'earns-its-place',
  results: Array.from({ length: attempts }, () => ({
    with: { pass: true },
    without: { pass: false },
  })),
};

test('the workflow distinguishes execution, recovery, and incomplete runs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'live-eval-outcome-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'receipts.json');
  const output = join(dir, 'output');
  const summary = join(dir, 'summary');
  const cases = [
    { step: 'success', receipt: passing, outcome: 'executed', qualified: true },
    {
      step: 'failure',
      receipt: { ...passing, verdict: 'no-lift' },
      outcome: 'executed',
      qualified: false,
    },
    { step: 'skipped', receipt: passing, outcome: 'not-run', qualified: false },
    {
      step: 'success',
      receipt: { ...passing, results: [] },
      outcome: 'not-run',
      qualified: false,
    },
  ];
  for (const { step, receipt, outcome, qualified } of cases) {
    writeFileSync(input, JSON.stringify(receipt));
    writeFileSync(output, '');
    const child = spawnSync(
      process.execPath,
      [
        'scripts/skill-evals/receipt.mjs',
        'verify',
        input,
        join(dir, 'outcome.json'),
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          DECISION: 'run',
          EVAL_STEP_OUTCOME: step,
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: summary,
          MAX_RUNS: String(maxRuns),
        },
      }
    );
    assert.equal(child.status, qualified ? 0 : 1, child.stderr);
    assert.equal(
      readFileSync(output, 'utf8'),
      `outcome=${outcome}\nremediation_qualified=${qualified}\n`
    );
  }
});
