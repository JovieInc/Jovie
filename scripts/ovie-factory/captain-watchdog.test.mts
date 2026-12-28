import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  type Captain,
  classify,
  decide,
  emptyState,
  type State,
} from './captain-watchdog.mts';

const cases = JSON.parse(
  readFileSync(new URL('./captain-watchdog.json', import.meta.url), 'utf8')
).cases as {
  code: string;
  message: string;
  kind: string;
}[];
const astra = cases[0];

function captain(overrides: Partial<Captain> = {}): Captain {
  return {
    name: 'Links',
    thread: 'JOVI-305',
    charter: 'JOV-17323',
    status: 'idle',
    model: 'openai/gpt-6.3-astra',
    failure: null,
    updatedAt: '2026-12-17T22:00:00.000Z',
    openAsks: 0,
    awaitingCi: 0,
    queued: false,
    lastMovementAt: '2026-12-17T22:00:00.000Z',
    openCharterWork: 0,
    nextLane: null,
    ...overrides,
  };
}
const failed = (overrides: Partial<Captain> = {}) =>
  captain({
    status: 'failed',
    failure: { code: astra.code, message: astra.message },
    ...overrides,
  });
const hour = (n: number) =>
  new Date(Date.parse('2026-12-17T23:00:00.000Z') + n * 3600_000).toISOString();

function run(captains: Captain[], state: State, at: string) {
  return decide({ now: at, captains }, state);
}

test('every recorded failure text classifies as recorded', () => {
  for (const c of cases)
    assert.equal(
      classify({ code: c.code, message: c.message }),
      c.kind,
      c.message
    );
  assert.equal(classify(null), 'none');
});

test('a transient model failure retries on its own model, then alerts once after two unrecovered runs', () => {
  const first = run([failed()], emptyState(), hour(0));
  assert.deepEqual(
    first.decisions.map(d => [d.outcome, d.action]),
    [['fixed', 'retry']]
  );
  assert.match(first.decisions[0].message ?? '', /Do not switch models/);
  assert.match(first.decisions[0].reason, /gpt-6\.3-astra/);

  const second = run([failed({ updatedAt: hour(0.5) })], first.state, hour(1));
  assert.deepEqual(
    second.decisions.map(d => [d.outcome, d.action]),
    [['fixed', 'retry']]
  );
  assert.equal(second.state.captains['JOVI-305'].tries, 2);

  const third = run([failed({ updatedAt: hour(1.5) })], second.state, hour(2));
  assert.deepEqual(
    third.decisions.map(d => [d.outcome, d.action]),
    [['alerted', 'alert']]
  );
  const fourth = run([failed({ updatedAt: hour(1.5) })], third.state, hour(3));
  assert.deepEqual(
    fourth.decisions.map(d => [d.outcome, d.action]),
    [['stalled', 'wait']]
  );

  const recovered = run(
    [captain({ status: 'working', lastMovementAt: hour(3.9) })],
    fourth.state,
    hour(4)
  );
  assert.equal(recovered.decisions[0].outcome, 'ok');
  assert.equal(recovered.state.captains['JOVI-305'], undefined);
});

test('the lock never sends two retries for one failure inside the backoff window', () => {
  const first = run([failed()], emptyState(), hour(0));
  const again = run(
    [failed()],
    first.state,
    new Date(Date.parse(hour(0)) + 30_000).toISOString()
  );
  assert.deepEqual(
    again.decisions.map(d => d.action),
    ['wait']
  );
  assert.equal(again.state.captains['JOVI-305'].tries, 1);
});

test('gateway and credit errors never retry and alert once', () => {
  const gateway = failed({
    failure: { code: 'LLM.Error.PaymentRequired', message: cases[5].message },
  });
  const first = run([gateway], emptyState(), hour(0));
  assert.deepEqual(
    first.decisions.map(d => [d.outcome, d.kind, d.action]),
    [['alerted', 'gateway_402', 'alert']]
  );
  const second = run([gateway], first.state, hour(1));
  assert.deepEqual(
    second.decisions.map(d => d.action),
    ['wait']
  );
});

test('unclassified failures are left alone and logged, alerting only after two runs', () => {
  const other = failed({
    failure: { code: 'Machine.Error', message: cases[7].message },
  });
  let state = emptyState();
  const actions: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = run([other], state, hour(i));
    state = r.state;
    actions.push(r.decisions[0].action);
  }
  assert.deepEqual(actions, ['none', 'none', 'alert']);
});

test('three fresh stalls in 30 minutes trip the breaker once and hold every retry', () => {
  const three = ['JOVI-305', 'JOVI-307', 'JOVI-310'].map((thread, i) =>
    failed({
      thread,
      name: thread,
      updatedAt: new Date(Date.parse(hour(0)) - i * 5 * 60_000).toISOString(),
    })
  );
  const tripped = run(three, emptyState(), hour(0));
  assert.equal(tripped.breakerTripped, true);
  assert.deepEqual(
    new Set(tripped.decisions.map(d => d.action)),
    new Set(['wait'])
  );
  const later = run(three, tripped.state, hour(1));
  assert.equal(later.breakerTripped, false);
  assert.equal(later.state.breaker.open, false);
  assert.deepEqual(
    new Set(later.decisions.map(d => d.action)),
    new Set(['retry'])
  );
});

test('an idle captain with open charter work gets one steer naming its next lane', () => {
  const idle = captain({
    openCharterWork: 2,
    nextLane: 'JOV-1 Fix redirects',
    lastMovementAt: hour(-5),
  });
  const first = run([idle], emptyState(), hour(0));
  assert.deepEqual(
    first.decisions.map(d => [d.outcome, d.action]),
    [['steered', 'steer']]
  );
  assert.match(first.decisions[0].message ?? '', /JOV-1 Fix redirects/);
  const second = run([idle], first.state, hour(1));
  assert.deepEqual(
    second.decisions.map(d => d.action),
    ['wait']
  );
  const third = run([idle], second.state, hour(2));
  assert.deepEqual(
    third.decisions.map(d => [d.outcome, d.action]),
    [['alerted', 'alert']]
  );
});

test('a captain that answers the steer is not steered again for a day', () => {
  const idle = captain({
    openCharterWork: 2,
    nextLane: 'JOV-1 Fix redirects',
    lastMovementAt: hour(-5),
  });
  const first = run([idle], emptyState(), hour(0));
  const answered = run(
    [{ ...idle, lastMovementAt: hour(0.2) }],
    first.state,
    hour(1)
  );
  assert.deepEqual(
    answered.decisions.map(d => [d.outcome, d.action]),
    [['ok', 'none']]
  );
  const later = run(
    [{ ...idle, lastMovementAt: hour(0.2) }],
    answered.state,
    hour(2)
  );
  assert.deepEqual(
    later.decisions.map(d => d.action),
    ['none']
  );
  const nextDay = run(
    [{ ...idle, lastMovementAt: hour(0.2) }],
    later.state,
    hour(24)
  );
  assert.deepEqual(
    nextDay.decisions.map(d => d.action),
    ['steer']
  );
});

test('an open Capy question without an inbox item must not pass as healthy', () => {
  const waiting = captain({
    status: 'waiting',
    openAsks: 1,
    ask: { key: 'question-a', kind: 'conversation' },
  });
  const first = run([waiting], emptyState(), hour(0));
  assert.deepEqual(
    first.decisions.map(d => [d.outcome, d.action]),
    [['waiting_on_tim', 'open_inbox']]
  );
});

test('questions for Tim, CI waits and queued seats are healthy, not stalls', () => {
  const r = run(
    [
      captain({ openAsks: 1, openCharterWork: 3 }),
      captain({ thread: 'JOVI-307', status: 'waiting' }),
      captain({ thread: 'JOVI-310', awaitingCi: 1, openCharterWork: 1 }),
      captain({ thread: 'JOVI-311', queued: true, openCharterWork: 1 }),
    ],
    emptyState(),
    hour(0)
  );
  assert.deepEqual(
    r.decisions.map(d => [d.outcome, d.kind]),
    [
      ['waiting_on_tim', 'waiting_on_tim'],
      ['waiting_on_tim', 'waiting_on_tim'],
      ['ok', 'waiting_on_ci'],
      ['ok', 'none'],
    ]
  );
  assert.deepEqual(
    r.decisions.map(d => d.action),
    ['wait', 'wait', 'none', 'none']
  );
});

test('a credit ask takes precedence over retry and alerts once per question', () => {
  const stopped = failed({ ask: { key: 'billing', kind: 'credits' } });
  const first = run([stopped], emptyState(), hour(0));
  assert.deepEqual(
    first.decisions.map(d => [d.outcome, d.action]),
    [['out_of_credits', 'alert']]
  );
  assert.equal(
    run([stopped], first.state, hour(1)).decisions[0].action,
    'wait'
  );
  assert.equal(
    run(
      [
        failed({
          failure: {
            code: '',
            message: 'Add credits or pick a plan to resume',
          },
        }),
      ],
      emptyState(),
      hour(0)
    ).decisions[0].outcome,
    'out_of_credits'
  );
});

test('a working captain with no movement for 3 hours is flagged, never interrupted, and alerts after two runs', () => {
  const quiet = captain({ status: 'working', lastMovementAt: hour(-3.5) });
  assert.equal(
    run(
      [captain({ status: 'working', lastMovementAt: hour(-2.5) })],
      emptyState(),
      hour(0)
    ).decisions[0].outcome,
    'ok'
  );
  let state = emptyState();
  const actions: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = run([quiet], state, hour(i));
    state = r.state;
    actions.push(r.decisions[0].action);
  }
  assert.deepEqual(actions, ['none', 'none', 'alert']);
});

test('the daily roll-up fires once per Los Angeles day', () => {
  const first = run([captain()], emptyState(), '2026-12-17T23:00:00.000Z');
  assert.equal(first.rollup, false);
  assert.equal(
    run([captain()], first.state, '2026-12-18T07:00:00.000Z').rollup,
    false
  );
  assert.equal(
    run([captain()], first.state, '2026-12-18T09:00:00.000Z').rollup,
    true
  );
});
