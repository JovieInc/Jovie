import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  evaluate,
  guard,
  guardBaselines,
  measure,
  parseGoldenPathSteps,
  ROWS,
  rate,
  SOURCES,
  STEP_MARKERS,
  sqlFor,
  validateRow,
  wilsonUpper,
} from './golden-path-ratchets.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const read = file => readFileSync(path.join(ROOT, file), 'utf8');
const baseline = row => JSON.parse(read(ROWS[row].baseline));
const clone = value => structuredClone(value);
const statuses = results =>
  Object.fromEntries(results.map(result => [result.key, result.status]));

test('maps every GOLDEN_PATH_STEPS id, in order', () => {
  assert.deepEqual(
    STEP_MARKERS.map(marker => marker.step),
    parseGoldenPathSteps(read(SOURCES.steps))
  );
  for (const marker of STEP_MARKERS) {
    assert.ok(
      marker.stage || marker.gap,
      `${marker.step} needs a stage or a gap`
    );
  }
});

test('recorded stages exist in the journey stage registry', () => {
  const registry = read('apps/web/lib/acquisition/artist-offer-funnel.ts');
  const recorded = /RECORDED_ARTIST_OFFER_STAGES = \[([\s\S]*?)\]/u.exec(
    registry
  )[1];
  for (const marker of STEP_MARKERS.filter(item => item.stage)) {
    assert.match(recorded, new RegExp(`'${marker.stage}'`), marker.stage);
  }
});

test('queries are count-only and use the unchanged app predicates', async () => {
  const { sql: activation } = await sqlFor('activation', '2026-12-19');
  const { sql: conversion } = await sqlFor('conversion', '2026-12-19');
  const activated =
    'EXISTS ( SELECT 1 FROM creator_profiles cp WHERE cp.user_id = u.id AND cp.onboarding_completed_at IS NOT NULL )';
  assert.ok(activation.includes(activated));
  assert.ok(activation.includes("u.created_at >= '2026-11-21 00:00:00'"));
  assert.ok(activation.includes("WHERE u.created_at < '2026-12-19 00:00:00'"));
  for (const sql of [activation, conversion]) {
    assert.ok(
      sql.includes('u.deleted_at IS NULL AND (u.account_class is null')
    );
    assert.ok(sql.includes('+synthetic-'), 'internal address rules inlined');
  }
  assert.ok(
    conversion.includes("COALESCE(j.first_touch ->> 'synthetic', '') <> 'true'")
  );
  assert.ok(conversion.includes('dualipa|testartist|nonexistent-artist'));
  assert.ok(conversion.includes('j.consent_revoked_at IS NULL'));
});

test('a changed app predicate shape fails closed instead of drifting', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'golden-path-ratchets-'));
  for (const file of Object.values(SOURCES)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), read(file));
  }
  const options = { root, pattern: 'x' };
  await sqlFor('activation', '2026-12-19', options);
  writeFileSync(
    path.join(root, SOURCES.activation),
    read(SOURCES.activation).replace(
      'return drizzleSql`EXISTS',
      'return drizzleSql`${extra} EXISTS'
    )
  );
  await assert.rejects(
    sqlFor('activation', '2026-12-19', options),
    /Unhandled interpolation in activatedUserSql/
  );
  writeFileSync(path.join(root, SOURCES.activation), 'export {};');
  await assert.rejects(
    sqlFor('activation', '2026-12-19', options),
    /Cannot read activatedUserSql/
  );
});

test('rejects malformed windows and rows', async () => {
  await assert.rejects(sqlFor('activation', '2026-02-30'), /Invalid date/);
  await assert.rejects(sqlFor('activation', '19-12-2026'), /YYYY-MM-DD/);
  const { sql } = await sqlFor('activation', '2026-12-19');
  const row = baseline('activation').raw;
  assert.throws(() => validateRow(sql, { ...row, extra: 1 }), /projections/);
  assert.throws(() => validateRow(sql, { ...row, signups_all: -1 }), /Invalid/);
  assert.throws(
    () => validateRow(sql, { ...row, signups_all: 1.5 }),
    /Invalid/
  );
});

for (const row of Object.keys(ROWS)) {
  test(`${row}: the committed raw row reproduces the committed reading`, async () => {
    const committed = baseline(row);
    const end = committed.reading.window.end.slice(0, 10);
    assert.equal(committed.reproduce.endsWith(`--end ${end}`), true);
    const stringly = Object.fromEntries(
      Object.entries(committed.raw).map(([key, value]) => [key, String(value)])
    );
    const { reading } = await measure(row, { end, rows: stringly });
    assert.deepEqual(reading, committed.reading);
    assert.ok(committed.source.includes('READ ONLY'));
    assert.ok(
      Date.parse(committed.measuredAt) >=
        Date.parse(committed.reading.window.end)
    );
  });

  test(`${row}: accepts the baseline and its guard`, () => {
    const committed = baseline(row);
    const results = evaluate(committed.reading, committed.reading);
    assert.ok(results.every(result => result.status !== 'regression'));
    guard(committed, committed);
    guard(committed);
  });
}

test('activation: rejects a regression fixture, tolerates noise', () => {
  const floor = baseline('activation').reading;
  const { successes, trials } = floor.rates.all;
  assert.ok(floor.rates.all.rate > 0, 'all-time activation has a floor');
  assert.equal(floor.rates.all.rate, rate(successes, trials).rate);
  const regression = clone(floor);
  regression.rates.all = rate(0, 1000);
  assert.ok(wilsonUpper(0, 1000) < floor.rates.all.rate);
  assert.equal(statuses(evaluate(floor, regression)).all, 'regression');
  const noise = clone(floor);
  noise.rates.all = rate(successes, trials + 1);
  assert.equal(statuses(evaluate(floor, noise)).all, 'pass');
  assert.equal(statuses(evaluate(floor, floor))['28d'], 'unbaselined');
});

test('activation: a vanished population fails when the baseline has a rate', () => {
  const floor = baseline('activation').reading;
  const empty = clone(floor);
  empty.rates.all = rate(0, 0);
  const result = evaluate(floor, empty).find(item => item.key === 'all');
  assert.equal(result.status, 'regression');
  assert.equal(result.detail, 'population vanished');
});

test('check fails when the internal address pattern differs from the baseline', async () => {
  const committed = baseline('activation');
  assert.equal(typeof committed.reading.internalAddressPattern, 'string');
  const end = committed.reading.window.end.slice(0, 10);
  const { reading } = await measure('activation', {
    end,
    rows: committed.raw,
    pattern: `${committed.reading.internalAddressPattern}|@meetjovie\\.com$`,
  });
  assert.equal(
    statuses(evaluate(committed.reading, reading)).internalAddressPattern,
    'regression'
  );
  guard({ ...committed, reading }, committed);
});

test('conversion: rejects a regression fixture and a lost producer', () => {
  const floor = clone(baseline('conversion').reading);
  const key = 'upgrade->hosted-test-checkout';
  const item = floor.conversions.find(entry => entry.key === key);
  Object.assign(item, { successes: 20, trials: 50, rate: 0.4 });
  const regression = clone(floor);
  Object.assign(
    regression.conversions.find(entry => entry.key === key),
    { successes: 5, trials: 50, rate: 0.1 }
  );
  assert.equal(statuses(evaluate(floor, regression))[key], 'regression');
  assert.equal(statuses(evaluate(floor, floor))[key], 'pass');
  const lost = clone(floor);
  const step = lost.steps.find(entry => entry.step === 'paid-value');
  Object.assign(step, { stage: null, gap: 'removed' });
  delete step.customer;
  lost.conversions = lost.conversions.filter(
    entry => entry.key !== 'hosted-test-checkout->paid-value'
  );
  const results = statuses(evaluate(floor, lost));
  assert.equal(results['paid-value'], 'regression');
  assert.equal(results['hosted-test-checkout->paid-value'], 'regression');
});

test('guard: a baseline may rise but never fall or drop a step', () => {
  const previous = baseline('activation');
  const raised = clone(previous);
  raised.reading.rates.all = { successes: 4, trials: 13, rate: 0.307692 };
  guard(raised, previous);
  const lowered = clone(previous);
  lowered.reading.rates.all = { successes: 2, trials: 13, rate: 0.153846 };
  assert.throws(() => guard(lowered, previous), /lowers all/);
  const tampered = clone(previous);
  tampered.reading.rates.all.rate = 0.5;
  assert.throws(() => guard(tampered), /does not match/);
  const conversion = baseline('conversion');
  const dropped = clone(conversion);
  Object.assign(
    dropped.reading.steps.find(entry => entry.step === 'start'),
    { stage: null }
  );
  assert.throws(() => guard(dropped, conversion), /drops start/);
});

test('guard: a stage remap needs an explicit stageChanges entry', () => {
  const previous = baseline('conversion');
  const remapped = clone(previous);
  Object.assign(
    remapped.reading.steps.find(entry => entry.step === 'paid-value'),
    { stage: 'checkout' }
  );
  assert.equal(
    statuses(evaluate(previous.reading, remapped.reading))['paid-value'],
    'regression'
  );
  assert.throws(() => guard(remapped, previous), /remaps paid-value/);
  remapped.stageChanges = {
    'paid-value': { from: 'paid', to: 'checkout', reason: 'x' },
  };
  assert.throws(() => guard(remapped, previous), /remaps paid-value/);
  remapped.stageChanges['paid-value'].reason =
    'paid stage producer retired; checkout completion is the paid signal';
  guard(remapped, previous);
});

test('guardBaselines: needs an explicit base and compares against it', () => {
  assert.throws(() => guardBaselines(undefined), /needs --base/);
  const committed = {
    activation: baseline('activation'),
    conversion: baseline('conversion'),
  };
  const files = Object.fromEntries(
    Object.entries(ROWS).map(([row, item]) => [item.baseline, committed[row]])
  );
  const higher = clone(committed.activation);
  higher.reading.rates.all = rate(5, 13);
  const at = previousActivation => ({
    git: (...cmd) => {
      if (cmd[0] === 'rev-parse') return 'base-sha';
      const file = cmd.at(-1).replace(/^base-sha:/, '');
      if (cmd[0] === 'ls-tree') return file;
      return JSON.stringify(
        file === ROWS.activation.baseline ? previousActivation : files[file]
      );
    },
    readFile: file => JSON.stringify(files[file]),
  });
  guardBaselines('merge-base', at(committed.activation));
  assert.throws(() => guardBaselines('merge-base', at(higher)), /lowers all/);
});

test('Wilson upper bound', () => {
  assert.equal(wilsonUpper(0, 0), null);
  assert.ok(Math.abs(wilsonUpper(3, 13) - 0.5026) < 0.001);
  assert.ok(Math.abs(wilsonUpper(0, 40) - 0.0876) < 0.001);
});
