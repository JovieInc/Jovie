import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  allowance,
  BASELINE_FILE,
  evaluate,
  failing,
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
