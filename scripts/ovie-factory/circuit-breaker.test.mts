import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  actions,
  type BreakerEvent,
  ESCALATE_MS,
  gate,
  metrics,
  QUIET_MS,
  readLedger,
  record,
  reduce,
  validate,
} from './circuit-breaker.mts';

const T0 = Date.parse('2026-12-11T10:00:00.000Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
const failure = (minutes: number, surface = 'billing-sync'): BreakerEvent => ({
  type: 'failure',
  surface,
  at: at(minutes),
  source: 'sentry_spike',
  env: 'staging',
  fingerprint: 'JOVIE-WEB-11B',
  reason: 'Stripe sync reports billing unavailable',
});

test('first failure opens the surface and asks for exactly one repair', () => {
  const surfaces = reduce([failure(0), failure(1), failure(2)]);
  assert.equal(surfaces['billing-sync'].phase, 'open');
  assert.equal(surfaces['billing-sync'].opens, 1);
  const out = actions(surfaces, at(3));
  assert.deepEqual(
    out.map(a => a.kind),
    ['file_repair']
  );
  const filed = reduce([
    failure(0),
    {
      type: 'repair_filed',
      surface: 'billing-sync',
      at: at(1),
      issue: 'JOV-1',
    },
    failure(2),
  ]);
  assert.deepEqual(actions(filed, at(3)), []);
});

test('a failure on one surface never gates another', () => {
  const surfaces = reduce([failure(0)]);
  assert.equal(gate(surfaces, 'billing-sync').allowed, false);
  assert.equal(gate(surfaces, 'signup').allowed, true);
});

test('closes only after merge, deploy to the tripped env, and a quiet passing probe', () => {
  const base: BreakerEvent[] = [
    failure(0),
    {
      type: 'repair_filed',
      surface: 'billing-sync',
      at: at(1),
      issue: 'JOV-1',
    },
    {
      type: 'repair_merged',
      surface: 'billing-sync',
      at: at(60),
      pr: 'JovieInc/Jovie#1',
      sha: 'abc',
    },
  ];
  let s = reduce(base);
  assert.equal(s['billing-sync'].phase, 'half_open');
  assert.equal(
    gate(s, 'billing-sync', true).allowed,
    false,
    'probe waits for deploy'
  );
  s = reduce([
    ...base,
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(70),
      env: 'production',
      sha: 'abc',
    },
  ]);
  assert.equal(s['billing-sync'].deployedAt, null, 'wrong environment');
  s = reduce([
    ...base,
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(70),
      env: 'staging',
      sha: 'other',
    },
  ]);
  assert.equal(s['billing-sync'].deployedAt, null, 'wrong sha');
  const deployed: BreakerEvent[] = [
    ...base,
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(70),
      env: 'staging',
      sha: 'abc',
    },
  ];
  s = reduce(deployed);
  assert.equal(
    gate(s, 'billing-sync').allowed,
    false,
    'ordinary runs still held'
  );
  assert.equal(
    gate(s, 'billing-sync', true).allowed,
    true,
    'one probe allowed'
  );
  s = reduce([
    ...deployed,
    {
      type: 'probe',
      surface: 'billing-sync',
      at: at(75),
      env: 'staging',
      ok: true,
    },
  ]);
  assert.equal(s['billing-sync'].phase, 'closed');
  assert.equal(s['billing-sync'].closedDurationsMs[0], 75 * 60_000);
  assert.equal(gate(s, 'billing-sync').allowed, true);
});

test('a probe inside the quiet window does not close the breaker', () => {
  const s = reduce([
    failure(0),
    {
      type: 'repair_merged',
      surface: 'billing-sync',
      at: at(10),
      pr: 'p',
      sha: 'abc',
    },
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(11),
      env: 'staging',
      sha: 'abc',
    },
    {
      type: 'probe',
      surface: 'billing-sync',
      at: at(QUIET_MS / 60_000 - 1),
      env: 'staging',
      ok: true,
    },
  ]);
  assert.equal(s['billing-sync'].phase, 'half_open');
});

test('a failed probe or a new failure reopens without filing a second repair', () => {
  for (const relapse of [
    {
      type: 'probe',
      surface: 'billing-sync',
      at: at(80),
      env: 'staging',
      ok: false,
    } as BreakerEvent,
    failure(80),
  ]) {
    const s = reduce([
      failure(0),
      {
        type: 'repair_filed',
        surface: 'billing-sync',
        at: at(1),
        issue: 'JOV-1',
      },
      {
        type: 'repair_merged',
        surface: 'billing-sync',
        at: at(60),
        pr: 'p',
        sha: 'abc',
      },
      {
        type: 'deployed',
        surface: 'billing-sync',
        at: at(70),
        env: 'staging',
        sha: 'abc',
      },
      relapse,
    ]);
    assert.equal(s['billing-sync'].phase, 'open');
    assert.equal(s['billing-sync'].issue, 'JOV-1');
    assert.equal(s['billing-sync'].opens, 1);
    assert.deepEqual(actions(s, at(81)), []);
  }
});

test('escalates once when open past the limit', () => {
  const events: BreakerEvent[] = [
    failure(0),
    {
      type: 'repair_filed',
      surface: 'billing-sync',
      at: at(1),
      issue: 'JOV-1',
    },
  ];
  const late = new Date(T0 + ESCALATE_MS).toISOString();
  assert.deepEqual(
    actions(reduce(events), late).map(a => a.kind),
    ['escalate']
  );
  events.push({ type: 'escalated', surface: 'billing-sync', at: late });
  assert.deepEqual(actions(reduce(events), late), []);
});

test('rejects malformed events', () => {
  assert.throws(() =>
    validate({
      type: 'failure',
      surface: 'Bad Surface',
      at: at(0),
    } as BreakerEvent)
  );
  assert.throws(() =>
    validate({
      type: 'probe',
      surface: 'x',
      at: at(0),
      env: 'staging',
    } as unknown as BreakerEvent)
  );
  assert.throws(() =>
    validate({
      type: 'nope',
      surface: 'x',
      at: at(0),
    } as unknown as BreakerEvent)
  );
});

test('ledger round-trips and skips torn or foreign rows', () => {
  const path = join(
    mkdtempSync(join(tmpdir(), 'breaker-')),
    'runs',
    'circuit-breaker.jsonl'
  );
  record(path, failure(0));
  appendFileSync(
    path,
    '{"schema": "jovie-circuit-br\n{"schema":"other/v1","event":{}}\n'
  );
  record(path, {
    type: 'run_blocked',
    surface: 'billing-sync',
    at: at(1),
    runner: 'golden-path',
  });
  assert.equal(readLedger(path).length, 2);
});

// Replay eval (JOV-16646 item 7), modeled on JOV-14719: one billing-sync fault, then an internal
// run against the flow every 5 minutes for 12 hours. The planted fix merges at hour 6 and deploys
// at hour 7. With the breaker, every run between trip and close is skipped and exactly one repair
// is filed. Without it (gate removed), every run hits the fault; the eval must tell them apart.
function replay(useBreaker: boolean) {
  const events: BreakerEvent[] = [failure(0)];
  let hits = 0;
  let repairs = 0;
  for (let m = 5; m <= 12 * 60; m += 5) {
    if (m === 6 * 60)
      events.push({
        type: 'repair_merged',
        surface: 'billing-sync',
        at: at(m),
        pr: 'fix',
        sha: 'f1',
      });
    if (m === 7 * 60)
      events.push({
        type: 'deployed',
        surface: 'billing-sync',
        at: at(m),
        env: 'staging',
        sha: 'f1',
      });
    const surfaces = reduce(events);
    for (const a of actions(surfaces, at(m)))
      if (a.kind === 'file_repair') {
        repairs++;
        events.push({
          type: 'repair_filed',
          surface: 'billing-sync',
          at: at(m),
          issue: 'JOV-R',
        });
      }
    const fixed = m >= 7 * 60;
    const phase = surfaces['billing-sync'].phase;
    if (
      useBreaker &&
      phase === 'half_open' &&
      gate(surfaces, 'billing-sync', true).allowed
    ) {
      events.push({
        type: 'probe',
        surface: 'billing-sync',
        at: at(m),
        env: 'staging',
        ok: fixed,
      });
      continue;
    }
    if (useBreaker && !gate(surfaces, 'billing-sync').allowed) {
      events.push({
        type: 'run_blocked',
        surface: 'billing-sync',
        at: at(m),
        runner: 'agent',
      });
      continue;
    }
    if (!fixed) {
      hits++;
      events.push(failure(m));
    }
  }
  return { hits, repairs, surfaces: reduce(events) };
}

test('replay eval: breaker stops internal runs against a failing flow and closes after the fix', () => {
  const on = replay(true);
  const off = replay(false);
  assert.equal(on.hits, 0);
  assert.equal(on.repairs, 1);
  assert.equal(on.surfaces['billing-sync'].phase, 'closed');
  assert.ok(metrics(on.surfaces).internal_runs_avoided > 0);
  assert.equal(
    off.hits,
    7 * 12 - 1,
    'without the gate every pre-fix run hits the fault'
  );
  assert.ok(off.hits > on.hits);
});
