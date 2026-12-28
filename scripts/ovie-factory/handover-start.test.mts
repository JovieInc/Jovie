import assert from 'node:assert/strict';
import { test } from 'node:test';
import fixtures from './captain-watchdog.json' with { type: 'json' };
import { classify } from './captain-watchdog.mts';
import { type Activity, decideStart } from './handover-start.mts';

const first = { session: 'first', handedAt: 0, attempt: 1 } as const;
const due = 300_000;
const empty = new Set<string>();
const stops = fixtures.cases.filter(c =>
  c.source.startsWith('Dec 27 synthetic stop:')
);

test('four redacted Dec 27 stops are not work, even when delivered as replies', () => {
  assert.equal(stops.length, 4);
  for (const stop of stops) {
    const activity: Activity = {
      ...stop,
      kind: 'work_reply',
      session: first.session,
      at: 1_000,
    };
    const result = decideStart(first, due, [activity], empty);
    assert.equal(result.action, 'return_to_todo', stop.source);
    assert.equal(result.retry, 'gem');
    assert.match(result.comment, /credits or cloud machine time/);
  }
  assert.equal(
    classify({ code: '429', message: 'Insufficient credits' }),
    'gateway_402'
  );
});

test('a running install needs no finish event; genuine work prevents duplicate launches', () => {
  const install: Activity = {
    session: first.session,
    at: 10_000,
    kind: 'command',
    message: 'pnpm install --frozen-lockfile',
  };
  assert.equal(
    decideStart(first, due + 60_000, [install], empty).action,
    'started'
  );
  for (const kind of ['file_read', 'commit', 'work_reply'] as const) {
    const action = { ...install, kind, message: 'Found the failing check.' };
    assert.equal(decideStart(first, due, [action], empty).action, 'started');
  }
});

test('only the handed session counts, once per attempt, after five minutes', () => {
  const irrelevant: Activity[] = [
    { session: 'other', at: 5, kind: 'command' },
    { session: first.session, at: -1, kind: 'commit' },
    { session: first.session, at: 1, kind: 'notice', message: 'Active' },
    { session: first.session, at: 2, kind: 'stop', message: 'Stopped' },
  ];
  assert.deepEqual(decideStart(first, due - 1, null, empty), {
    action: 'wait',
    dueAt: due,
  });
  assert.equal(decideStart(first, due, null, empty).action, 'unverified');
  const handled = new Set<string>();
  const miss = decideStart(first, due, irrelevant, handled);
  assert.equal(miss.action, 'return_to_todo');
  assert.match(miss.comment, /No work activity/);
  handled.add(miss.session);
  assert.equal(decideStart(first, due, irrelevant, handled).action, 'handled');
  const gem = { session: 'gem', handedAt: due, attempt: 2 } as const;
  assert.equal(decideStart(gem, due, [], handled).action, 'wait');
  const second = decideStart(gem, due * 2, [], handled);
  assert.equal(second.action, 'failed');
  assert.match(second.alert, /No work activity/);
  handled.add(second.session);
  assert.equal(decideStart(gem, due * 2, [], handled).action, 'handled');
});
