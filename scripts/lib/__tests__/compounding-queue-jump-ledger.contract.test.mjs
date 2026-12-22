import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  COMPOUNDING_LABEL,
  JUMP_BATCH_S,
  JUMP_EVENT_CONTEXT,
  jumpBudgetFromEvents,
  jumpEventDescription,
  jumpKind,
  jumpTicketGranted,
  MAX_JUMPED,
  REVERT_LABEL,
} from '../compounding-queue-jump.mjs';
import { MARKETING_FAST_TRACK_LABEL } from '../marketing-fast-track.mjs';

// The hourly jump budget's append-only ledger (formal model
// scripts/formal/models/queue-jump-budget.tla.ts). Split out of
// compounding-queue-jump.test.mjs (size-500).
const compounding = labels => ({
  number: 1,
  labels: { nodes: labels.map(name => ({ name })) },
});
const now = Date.parse('2026-12-08T21:00:00.000Z');

describe('jump ledger (formal model queue-jump-budget)', () => {
  const event = (id, pr, secondsAgo, kind = 'capped') => ({
    id,
    context: JUMP_EVENT_CONTEXT,
    description: jumpEventDescription(pr, kind),
    created_at: new Date(now - secondsAgo * 1000).toISOString(),
  });

  test('counts every jump in the rolling hour, from any commit, once', () => {
    const statuses = [
      event(3, 12, 60),
      event(2, 11, 1800, 'exempt'),
      event(2, 11, 1800, 'exempt'), // the same status read from two refs
      event(1, 10, JUMP_BATCH_S + 1), // outside the window
      {
        id: 9,
        context: 'other/v1',
        description: 'jump #1 capped',
        created_at: new Date(now).toISOString(),
      },
      {
        id: 8,
        context: JUMP_EVENT_CONTEXT,
        description: 'garbage',
        created_at: new Date(now).toISOString(),
      },
    ];
    assert.equal(jumpBudgetFromEvents(statuses, now).count, 2);
  });

  test('a capped jump holds a ticket only when fewer than MAX were charged before it', () => {
    const before = Array.from({ length: MAX_JUMPED - 1 }, (_, i) =>
      event(i + 1, 20 + i, 600)
    );
    const own = event(50, 1, 0);
    assert.equal(jumpTicketGranted([...before, own], 50), true);
    // A concurrent charge with a lower id got there first.
    const raced = event(49, 2, 0);
    assert.equal(jumpTicketGranted([...before, raced, own], 50), false);
    assert.equal(jumpTicketGranted([...before, raced, own], 49), true);
    // Charges older than an hour before ours do not count.
    const old = Array.from({ length: MAX_JUMPED }, (_, i) =>
      event(i + 1, 30 + i, JUMP_BATCH_S + 60)
    );
    assert.equal(jumpTicketGranted([...old, own], 50), true);
  });

  test('an exempt (security, pin, revert, forced) jump always holds its ticket but is charged', () => {
    const full = Array.from({ length: MAX_JUMPED }, (_, i) =>
      event(i + 1, 20 + i, 60)
    );
    const exempt = event(60, 3, 0, 'exempt');
    assert.equal(jumpTicketGranted([...full, exempt], 60), true);
    assert.equal(
      jumpBudgetFromEvents([...full, exempt], now).count,
      MAX_JUMPED + 1
    );
  });

  test('a charge that cannot be read back holds no ticket (fail closed)', () => {
    assert.equal(jumpTicketGranted([event(1, 2, 0)], 77), false);
  });

  test('jump kind: only plain compounding work is capped', () => {
    assert.equal(jumpKind(compounding([COMPOUNDING_LABEL])), 'capped');
    assert.equal(jumpKind(compounding([COMPOUNDING_LABEL]), true), 'exempt');
    assert.equal(
      jumpKind(compounding([COMPOUNDING_LABEL, REVERT_LABEL])),
      'exempt'
    );
    assert.equal(
      jumpKind({
        number: 1,
        head: { ref: 'compounding/ci-pin-819b74e3' },
        labels: [],
      }),
      'exempt'
    );
    // Marketing fast-track jumps ignore the hourly cap, so the ledger charges
    // them as exempt and never refuses their ticket.
    assert.equal(jumpKind(compounding([MARKETING_FAST_TRACK_LABEL])), 'exempt');
  });
});
