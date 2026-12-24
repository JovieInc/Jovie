import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  allowance,
  BASELINE_FILE,
  evaluate,
  failing,
  labSetup,
  SETTLE,
  settleVerdict,
  simulateSettle,
  summarize,
  summarizeStep,
  validate,
} from './golden-path-vitals.mts';

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
const clone = () => structuredClone(baseline);
const measuredStep = Object.entries(baseline.steps).find(
  ([, row]) => !('blocked' in row)
);
if (!measuredStep) throw new Error('baseline has no measured step');
const [step] = measuredStep;

test('summarizes lab runs as median and nearest-rank p75', () => {
  assert.deepEqual(summarize([900, 1100, 1000, 1300, 1200]), {
    median: 1100,
    p75: 1200,
  });
  assert.deepEqual(summarize([10, 20, 30, 40]), { median: 20, p75: 30 });
  assert.throws(() => summarize([]));
  assert.ok('blocked' in summarizeStep([{ lcp: 1, inp: 0 }, null]));
});

test('accepts the committed baseline as a reading', () => {
  const rows = evaluate(clone(), baseline);
  assert.ok(!failing(rows));
  assert.ok(rows.some(row => row.status === 'pass'));
});

test('rejects a regression fixture past the baseline noise band, not the target', () => {
  const reading = clone();
  const row = reading.steps[step];
  const base = row.lcp.p75;
  row.lcp = { median: base, p75: allowance(base, 'lcp', baseline.noise) };
  assert.ok(!failing(evaluate(reading, baseline)));
  row.lcp = { median: base, p75: allowance(base, 'lcp', baseline.noise) + 1 };
  const rows = evaluate(reading, baseline).filter(
    r => r.status === 'regression'
  );
  assert.deepEqual(
    rows.map(r => [r.key, r.metric]),
    [[step, 'lcp']]
  );
});

test('a measured step that stops producing samples fails as incomplete', () => {
  const reading = clone();
  reading.steps[step] = { blocked: '5 of 5 lab runs produced no LCP' };
  assert.ok(failing(evaluate(reading, baseline)));
  assert.ok(
    evaluate(reading, baseline).some(
      r => r.key === step && r.status === 'incomplete'
    )
  );
});

test('baselines can tighten but cannot rise, widen noise, drop or unmeasure a step', () => {
  const tighter = clone();
  const row = tighter.steps[step];
  row.lcp = {
    median: row.lcp.median - 1 < 0 ? 0 : row.lcp.median - 1,
    p75: row.lcp.p75 - 1,
  };
  if (row.lcp.median > row.lcp.p75) row.lcp.median = row.lcp.p75;
  validate(tighter, baseline);
  const raised = clone();
  raised.steps[step].lcp.p75 += 1;
  assert.throws(() => validate(raised, baseline));
  assert.throws(() =>
    validate(
      {
        ...clone(),
        noise: { ...baseline.noise, ratio: baseline.noise.ratio + 0.1 },
      },
      baseline
    )
  );
  const dropped = clone();
  delete dropped.steps[step];
  assert.throws(() => validate(dropped, baseline));
  const unmeasured = clone();
  unmeasured.steps[step] = { blocked: 'gone' };
  assert.throws(() => validate(unmeasured, baseline));
});

test('input waits for a hero that paints 1700 or 2600 ms late and reports it as LCP', () => {
  for (const delay of [1_700, 2_600]) {
    const run = simulateSettle(
      [
        { atMs: 600, lcp: 600 },
        { atMs: 600 + delay, lcp: 600 + delay },
      ],
      [{ startMs: 0, endMs: 900 }]
    );
    assert.equal(run.lcp, 600 + delay, `delay ${delay}`);
    assert.ok(run.inputAtMs >= 600 + delay + SETTLE.quietMs);
  }
});

test('a delayed hero fails the check against a baseline measured without the delay', () => {
  const fast = simulateSettle([{ atMs: 600, lcp: 600 }]);
  const late = simulateSettle([
    { atMs: 600, lcp: 600 },
    { atMs: 3_200, lcp: 3_200 },
  ]);
  const runs = n => Array.from({ length: 7 }, () => n);
  const base = clone();
  base.steps[step] = summarizeStep(runs({ lcp: fast.lcp, inp: 24 }));
  const reading = clone();
  reading.steps[step] = summarizeStep(runs({ lcp: late.lcp, inp: 24 }));
  const rows = evaluate(reading, base);
  assert.ok(failing(rows));
  assert.deepEqual(
    rows.filter(r => r.status === 'regression').map(r => [r.key, r.metric]),
    [[step, 'lcp']]
  );
});

test('a run whose LCP never settles or never appears fails instead of measuring early', () => {
  const restless = Array.from({ length: 30 }, (_, i) => ({
    atMs: 500 + i * 3_000,
    lcp: 500 + i * 3_000,
  }));
  assert.equal(simulateSettle(restless), null);
  assert.equal(
    simulateSettle([{ atMs: 600, lcp: 600 }], [{ startMs: 0, endMs: 60_000 }]),
    null
  );
  assert.equal(simulateSettle([]), null);
  assert.equal(
    settleVerdict({
      elapsedMs: 10_000,
      lastCandidateMs: 1_000,
      inflight: 1,
      lastNetworkMs: 9_000,
    }),
    'wait'
  );
  const reading = clone();
  reading.steps[step] = summarizeStep([
    ...Array(6).fill({ lcp: 1, inp: 0 }),
    null,
  ]);
  assert.ok(failing(evaluate(reading, baseline)));
});

test('a reading taken with a different lab setup fails the check', () => {
  const { setup } = baseline;
  for (const change of [
    { runs: 3 },
    { chromium: '1.0.0.0' },
    { handle: 'someone-else' },
    { throttle: { ...setup.throttle, cpuRate: 1 } },
    { viewport: { ...setup.viewport, width: 1280 } },
    { requests: 'everything' },
  ]) {
    const reading = { ...clone(), setup: { ...setup, ...change } };
    const rows = evaluate(reading, baseline);
    assert.ok(failing(rows), JSON.stringify(change));
    assert.ok(rows.some(r => r.status === 'setup-mismatch'));
  }
  assert.deepEqual(
    labSetup(setup.chromium, setup.runs, setup.handle),
    setup,
    'committed setup matches what the harness records'
  );
  assert.throws(() => validate({ ...clone(), setup: undefined }));
});
