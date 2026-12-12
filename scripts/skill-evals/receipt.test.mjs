import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RECEIPT_SCHEMA } from './live.mjs';
import { isDue, runOutcome } from './receipt.mjs';

test('Tuesday delivery checks the last executed receipt age', () => {
  const tuesday = new Date('2026-12-08T03:00:00Z');
  const prior = {
    schema: RECEIPT_SCHEMA,
    status: 'executed',
    tasks: 4,
  };
  assert.equal(isDue(null, tuesday), true);
  assert.equal(
    isDue({ ...prior, ranAt: '2026-12-01T03:00:00Z' }, tuesday),
    true
  );
  assert.equal(
    isDue({ ...prior, ranAt: '2026-12-02T03:00:00Z' }, tuesday),
    true
  );
  assert.equal(
    isDue({ ...prior, ranAt: '2026-12-06T03:00:00Z' }, tuesday),
    false
  );
  assert.equal(
    isDue(
      { ...prior, status: 'skipped-not-due', ranAt: '2026-12-06T03:00:00Z' },
      tuesday
    ),
    true
  );
  assert.equal(
    isDue({ ...prior, ranAt: '2026-12-09T03:00:00Z' }, tuesday),
    true
  );
});

test('only a full set of completed task pairs counts as executed', () => {
  const now = new Date('2026-12-08T03:00:00Z');
  const row = { with: { pass: false }, without: { pass: true } };
  const receipt = {
    schema: RECEIPT_SCHEMA,
    verdict: 'failing',
    results: [row],
  };
  assert.equal(runOutcome('run', receipt, 1, now).status, 'executed');
  assert.equal(runOutcome('run', receipt, 2, now).status, 'not-run');
  assert.equal(
    runOutcome('run', { ...receipt, results: [] }, 0, now).status,
    'not-run'
  );
  const failed = { ...row, with: { pass: false, error: 'relay unavailable' } };
  assert.equal(
    runOutcome('run', { ...receipt, results: [failed] }, 1, now).status,
    'not-run'
  );
});

test('the workflow verifier exits red when a due eval was skipped', t => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-eval-receipt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const { decision, expected, status } of [
    { decision: 'run', expected: 'not-run', status: 1 },
    { decision: 'skipped-overdue', expected: 'skipped-overdue', status: 1 },
    { decision: 'skipped-not-due', expected: 'skipped-not-due', status: 0 },
  ]) {
    const outcome = join(dir, 'outcome.json');
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const child = spawnSync(
      process.execPath,
      [
        'scripts/skill-evals/receipt.mjs',
        'verify',
        join(dir, 'missing.json'),
        outcome,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          DECISION: decision,
          EVAL_STEP_OUTCOME: 'skipped',
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: join(dir, 'summary'),
        },
      }
    );
    assert.equal(child.status, status, child.stderr);
    assert.equal(JSON.parse(readFileSync(outcome, 'utf8')).status, expected);
    assert.equal(
      readFileSync(output, 'utf8'),
      `outcome=${expected}\nremediation_qualified=false\n`
    );
  }
});

test('the workflow verifier surfaces relay causes when a due eval could not run', t => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-eval-receipt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const receipts = join(dir, 'receipts.json');
  const outcome = join(dir, 'outcome.json');
  const output = join(dir, 'output');
  writeFileSync(
    receipts,
    JSON.stringify([
      {
        schema: RECEIPT_SCHEMA,
        skill: 'copywriting',
        verdict: 'error',
        results: [
          {
            id: 'hero-rewrite',
            attempt: 1,
            with: { pass: false, error: 'workers-ai relay 403: forbidden' },
            without: { pass: false, error: 'workers-ai relay 403: forbidden' },
          },
        ],
        errors: [
          'hero-rewrite attempt 1 with: workers-ai relay 403: forbidden',
        ],
      },
    ])
  );
  writeFileSync(output, '');
  const child = spawnSync(
    process.execPath,
    ['scripts/skill-evals/receipt.mjs', 'verify', receipts, outcome],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        DECISION: 'run',
        EVAL_STEP_OUTCOME: 'failure',
        MAX_RUNS: '24',
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: join(dir, 'summary'),
      },
    }
  );
  assert.equal(child.status, 1, child.stderr);
  assert.match(child.stderr, /Relay causes: copywriting: /);
  assert.equal(JSON.parse(readFileSync(outcome, 'utf8')).status, 'not-run');
});

test('a scheduled skip preserves the prior receipt and manual dispatch runs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-eval-receipt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const prior = join(dir, 'prior.json');
  const output = join(dir, 'output');
  const receipt = JSON.stringify({
    schema: RECEIPT_SCHEMA,
    status: 'executed',
    tasks: 4,
    ranAt: '2026-12-06T03:00:00Z',
  });
  writeFileSync(prior, receipt);
  const freezeClock =
    'data:text/javascript,' +
    encodeURIComponent(
      "import { mock } from 'node:test';" +
        "mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-08T03:00:00Z') });"
    );
  for (const [event, expected] of [
    ['schedule', 'skipped-not-due'],
    ['workflow_dispatch', 'run'],
  ]) {
    writeFileSync(output, '');
    const child = spawnSync(
      process.execPath,
      [
        '--import',
        freezeClock,
        'scripts/skill-evals/receipt.mjs',
        'due',
        prior,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          FORCE_EVAL: String(event === 'workflow_dispatch'),
          GITHUB_OUTPUT: output,
          WEEKDAY: '',
        },
      }
    );
    assert.equal(child.status, 0, child.stderr);
    assert.equal(readFileSync(output, 'utf8'), `decision=${expected}\n`);
    assert.equal(readFileSync(prior, 'utf8'), receipt);
  }
});
