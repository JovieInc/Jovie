import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  ANTI_STARVATION_PRODUCT_HEAD_S,
  COMPOUNDING_LABEL,
  compareIntakeCandidates,
  compoundingJumpEligible,
  JUMP_BATCH_S,
  jumpBudgetDescription,
  MAX_JUMPED,
  nextJumpBudget,
  planCompoundingReenqueue,
  REVERT_LABEL,
  readJumpBudgetFromStatus,
} from '../compounding-queue-jump.mjs';

const compounding = labels => ({
  number: 1,
  labels: { nodes: labels.map(name => ({ name })) },
});
const now = Date.parse('2026-12-08T21:00:00.000Z');

describe('intake ordering', () => {
  test('ci-pin sorts ahead of other compounding', () => {
    const pin = {
      number: 1,
      updated_at: '2026-12-08T00:00:00Z',
      head: { ref: 'compounding/ci-pin-819b74e3' },
      labels: [{ name: 'compounding' }],
    };
    const other = {
      number: 2,
      updated_at: '2026-12-08T00:00:00Z',
      labels: [{ name: 'compounding' }],
    };
    assert.ok(compareIntakeCandidates(pin, other) < 0);
  });

  test('compounding sorts ahead of marketing then FIFO', () => {
    const a = {
      number: 1,
      updated_at: '2026-12-08T00:00:00Z',
      labels: [{ name: 'compounding' }],
    };
    const b = {
      number: 2,
      updated_at: '2026-12-08T00:00:00Z',
      labels: [{ name: 'priority:marketing' }],
    };
    const c = { number: 3, updated_at: '2026-12-07T00:00:00Z', labels: [] };
    assert.ok(compareIntakeCandidates(a, b) < 0);
    assert.ok(compareIntakeCandidates(b, c) < 0);
    assert.ok(compareIntakeCandidates(a, c) < 0);
  });
});

describe('jump eligibility', () => {
  test('requires compounding label', () => {
    assert.deepEqual(
      compoundingJumpEligible({
        pr: compounding([]),
        queueEntries: [],
        nowMs: now,
      }).reason,
      'not-compounding'
    );
  });

  test('ci-pin may jump when hourly compounding cap is full', () => {
    const pr = {
      number: 10,
      labels: { nodes: [{ name: COMPOUNDING_LABEL }] },
      headRefName: 'compounding/ci-pin-819b74e3',
    };
    assert.deepEqual(
      compoundingJumpEligible({
        pr,
        queueEntries: [
          {
            number: 11,
            position: 1,
            compounding: false,
            state: 'MERGEABLE',
            enqueuedAt: '2026-12-08T20:00:00.000Z',
          },
        ],
        jumpBudget: { count: MAX_JUMPED },
        nowMs: now,
      }),
      { eligible: true, reason: 'ci-pin-priority' }
    );
  });

  test('respects hourly cap unless main-red-revert', () => {
    const pr = compounding([COMPOUNDING_LABEL]);
    assert.deepEqual(
      compoundingJumpEligible({
        pr,
        queueEntries: [],
        jumpBudget: { count: MAX_JUMPED },
        nowMs: now,
      }).eligible,
      false
    );
    assert.equal(
      compoundingJumpEligible({
        pr: compounding([COMPOUNDING_LABEL, REVERT_LABEL]),
        queueEntries: [],
        jumpBudget: { count: MAX_JUMPED },
        nowMs: now,
      }).eligible,
      true
    );
  });

  test('anti-starvation blocks jumping over a young product head', () => {
    const result = compoundingJumpEligible({
      pr: compounding([COMPOUNDING_LABEL]),
      queueEntries: [
        {
          number: 9,
          position: 1,
          state: 'QUEUED',
          compounding: false,
          enqueuedAt: new Date(
            now - (ANTI_STARVATION_PRODUCT_HEAD_S - 60) * 1000
          ).toISOString(),
        },
      ],
      nowMs: now,
    });
    assert.equal(result.eligible, false);
    assert.equal(result.reason, 'anti-starvation-product-head');
  });

  test('allows jump with empty queue', () => {
    assert.equal(
      compoundingJumpEligible({
        pr: compounding([COMPOUNDING_LABEL]),
        queueEntries: [],
        nowMs: now,
      }).eligible,
      true
    );
  });
});

describe('jump budget status', () => {
  test('parses and rolls the window', () => {
    const start = now - 30_000;
    const parsed = readJumpBudgetFromStatus(
      { description: jumpBudgetDescription(1, start) },
      now
    );
    assert.equal(parsed.count, 1);
    assert.equal(parsed.windowStartMs, start);
    const rolled = readJumpBudgetFromStatus(
      { description: jumpBudgetDescription(2, start - JUMP_BATCH_S * 1000) },
      now
    );
    assert.equal(rolled.count, 0);
    assert.equal(
      nextJumpBudget({ count: 1, windowStartMs: start }, true, now).count,
      2
    );
  });
});

describe('reenqueue plan', () => {
  test('dequeues before jumping an already-queued compounding PR', () => {
    assert.deepEqual(
      planCompoundingReenqueue([{ number: 7, position: 2 }], 7),
      {
        step: 'dequeue-then-enqueue-with-jump',
        staleAt: 2,
      }
    );
  });
});
