// Spend Guard's cycle-end derivation and per-service rate-of-change alerts (2026-12-06 hardening).
// Every clock here is a fixed `now` passed to the code under test.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  billingCyclePeriodKey,
  isBillingCycleClosed,
  periodEndFor,
  project,
  serviceAnomalies,
} from '../spend-guard.mjs';

test('periodEndFor derives the cycle end so a stored date can never go stale', () => {
  // 2026-11-15 is the first day of a new cycle; the old stored end (2026-11-14) made every read throw.
  assert.equal(
    periodEndFor(new Date('2026-11-15T20:00:00Z'), 15),
    '2026-12-14'
  );
  assert.equal(
    periodEndFor(new Date('2026-12-06T05:00:00Z'), 15),
    '2026-12-14'
  );
  // 2026-12-15 06:00Z is still Dec 14 in Los Angeles: the cycle has not rolled yet.
  assert.equal(
    periodEndFor(new Date('2026-12-15T06:00:00Z'), 15),
    '2026-12-14'
  );
  assert.equal(
    periodEndFor(new Date('2026-12-20T12:00:00Z'), 15),
    '2027-01-14'
  );
  assert.equal(
    periodEndFor(new Date('2027-01-03T12:00:00Z'), 15),
    '2027-01-14'
  );
  assert.throws(
    () => periodEndFor(new Date('2026-12-06T05:00:00Z'), 0),
    /cycle start day/
  );
  assert.equal(
    billingCyclePeriodKey(new Date('2026-12-29T18:00:00Z'), 15),
    '2026-12-15..2027-01-14'
  );
  assert.equal(
    isBillingCycleClosed(
      '2026-11-14..2026-12-14',
      new Date('2026-12-29T18:00:00Z')
    ),
    true
  );
  assert.equal(
    isBillingCycleClosed(
      '2026-12-15..2027-01-14',
      new Date('2026-12-29T18:00:00Z')
    ),
    false
  );
  // The derived end always passes project(): it is never before now.
  const now = new Date('2026-12-15T06:00:00Z');
  assert.doesNotThrow(() =>
    project({
      series: [],
      spentUsd: 1,
      budgetUsd: 250,
      periodEnd: periodEndFor(now, 15),
      now,
    })
  );
});

const day = (d, services) => ({ day: d, usd: 0, services });
const svc = (name, cost) => ({ name, cost });
const days = (n, from = '2026-11-20') =>
  Array.from({ length: n }, (_, i) => {
    const t = new Date(`${from}T12:00:00Z`);
    t.setUTCDate(t.getUTCDate() + i);
    return t.toISOString().slice(0, 10);
  });

test('serviceAnomalies flags a one-day resource spike', () => {
  const ds = days(9);
  const series = ds.map((d, i) =>
    day(d, [
      svc('Blob Simple Operations', i === 8 ? 4 : 0.5),
      svc('CDN Requests', 1),
    ])
  );
  const now = new Date('2026-11-29T20:00:00Z');
  const out = serviceAnomalies(series, { now });
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'resource-spike');
  assert.equal(out[0].resource, 'Blob Simple Operations');
});

test('serviceAnomalies flags a slow week-over-week creep that never triples', () => {
  // CDN requests ~$3/day for a week, then ~$6/day: no single day triples, but the bill doubles.
  const ds = days(14);
  const series = ds.map((d, i) =>
    day(d, [svc('CDN Requests', i < 7 ? 3 : 5 + (i % 2)), svc('Pro', 20)])
  );
  const out = serviceAnomalies(series, {
    now: new Date('2026-12-05T20:00:00Z'),
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'resource-creep');
  assert.equal(out[0].resource, 'CDN Requests');
});

test('serviceAnomalies ignores noise, flat spend, partial today and the fixed Pro seat', () => {
  const ds = days(15);
  const flat = ds.map(d => day(d, [svc('CDN Requests', 3), svc('Pro', 20)]));
  assert.deepEqual(
    serviceAnomalies(flat, { now: new Date('2026-12-04T20:00:00Z') }),
    []
  );
  // Today (partial, Dec 4 LA) spikes but is excluded until complete.
  const todayOnly = flat.map((d, i) =>
    i === 14 ? day(d.day, [svc('CDN Requests', 50)]) : d
  );
  assert.deepEqual(
    serviceAnomalies(todayOnly, { now: new Date('2026-12-04T20:00:00Z') }),
    []
  );
  // Cents tripling is under the floor.
  const cents = ds
    .slice(0, 9)
    .map((d, i) => day(d, [svc('Image Optimization', i === 8 ? 0.06 : 0.02)]));
  assert.deepEqual(
    serviceAnomalies(cents, { now: new Date('2026-12-04T20:00:00Z') }),
    []
  );
  assert.deepEqual(
    serviceAnomalies([], { now: new Date('2026-12-06T05:00:00Z') }),
    []
  );
});
