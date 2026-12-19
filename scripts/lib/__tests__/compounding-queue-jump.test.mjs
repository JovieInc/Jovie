import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  ANTI_STARVATION_PRODUCT_HEAD_S,
  COMPOUNDING_LABEL,
  compareIntakeCandidates,
  compoundingJumpEligible,
  JUMP_BATCH_S,
  JUMP_EVENT_CONTEXT,
  jumpBudgetFromEvents,
  jumpEventDescription,
  jumpKind,
  jumpTicketGranted,
  MAX_JUMPED,
  planCompoundingReenqueue,
  REVERT_LABEL,
  securityRejumpWanted,
} from '../compounding-queue-jump.mjs';
import { MARKETING_FAST_TRACK_LABEL } from '../marketing-fast-track.mjs';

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

const security = (severity, number = 20) => ({
  number,
  updated_at: '2026-12-08T00:00:00Z',
  headRefName: `dependabot/npm_and_yarn/pkg-${number}`,
  labels: {
    nodes: [
      { name: 'security-fast-track' },
      { name: `security-severity:${severity}` },
    ],
  },
});

describe('security fast-track tier (JOV-17523)', () => {
  test('critical and high sort ahead of ci-pin; medium stays FIFO', () => {
    const pin = {
      number: 1,
      updated_at: '2026-12-01T00:00:00Z',
      head: { ref: 'compounding/ci-pin-819b74e3' },
      labels: [{ name: 'compounding' }],
    };
    const plain = { number: 2, updated_at: '2026-12-01T00:00:00Z', labels: [] };
    assert.ok(
      compareIntakeCandidates(security('critical'), security('high', 21)) < 0
    );
    assert.ok(compareIntakeCandidates(security('high'), pin) < 0);
    assert.ok(compareIntakeCandidates(plain, security('medium')) < 0);
    assert.ok(compareIntakeCandidates(plain, security('low')) < 0);
  });

  test('high jumps past a full cap, a young product head and young builds', () => {
    assert.deepEqual(
      compoundingJumpEligible({
        pr: security('high'),
        queueEntries: [
          {
            number: 11,
            position: 1,
            compounding: false,
            state: 'AWAITING_CHECKS',
            enqueuedAt: new Date(now - 60_000).toISOString(),
          },
        ],
        jumpBudget: { count: MAX_JUMPED },
        nowMs: now,
      }),
      { eligible: true, reason: 'security-high-priority' }
    );
  });

  test('a Codex Security branch is high without a severity label', () => {
    const pr = {
      number: 5,
      headRefName: 'codex-security/arp_1',
      labels: { nodes: [] },
    };
    assert.equal(
      compoundingJumpEligible({ pr, queueEntries: [], nowMs: now }).reason,
      'security-empty-queue'
    );
  });

  test('medium and low are not jump candidates', () => {
    for (const severity of ['medium', 'low']) {
      assert.equal(
        compoundingJumpEligible({
          pr: security(severity),
          queueEntries: [],
          nowMs: now,
        }).reason,
        'not-compounding'
      );
    }
  });

  test('the head never re-jumps', () => {
    assert.deepEqual(
      compoundingJumpEligible({
        pr: security('critical'),
        queueEntries: [
          {
            number: 20,
            position: 1,
            state: 'QUEUED',
            compounding: false,
            enqueuedAt: '2026-12-08T20:00:00.000Z',
          },
        ],
        nowMs: now,
      }),
      { eligible: false, reason: 'already-head' }
    );
  });

  test('a queued security PR re-jumps once and never past another security PR', () => {
    const pr = security('high');
    assert.equal(
      securityRejumpWanted(pr, [
        { number: 9, position: 1, securityJump: false },
        { number: 20, position: 2, securityJump: true },
      ]),
      true
    );
    assert.equal(
      securityRejumpWanted(pr, [
        { number: 9, position: 1, securityJump: true },
        { number: 20, position: 2, securityJump: true },
      ]),
      false
    );
    assert.equal(
      securityRejumpWanted(pr, [
        { number: 20, position: 1, securityJump: true },
      ]),
      false
    );
    assert.equal(securityRejumpWanted(pr, []), false);
    assert.equal(
      securityRejumpWanted(security('medium'), [
        { number: 9, position: 1 },
        { number: 20, position: 2 },
      ]),
      false
    );
  });
});

describe('marketing fast-track tier', () => {
  const marketing = (number = 30) => ({
    number,
    updated_at: '2026-12-01T00:00:00Z',
    labels: [{ name: 'marketing-fast-track' }],
  });

  test('sorts after security and ci-pin, ahead of other compounding and priority:marketing', () => {
    const pin = {
      number: 1,
      updated_at: '2026-12-01T00:00:00Z',
      head: { ref: 'compounding/ci-pin-819b74e3' },
      labels: [{ name: 'compounding' }],
    };
    const other = {
      number: 2,
      updated_at: '2026-12-01T00:00:00Z',
      labels: [{ name: 'compounding' }],
    };
    const priority = {
      number: 3,
      updated_at: '2026-12-01T00:00:00Z',
      labels: [{ name: 'priority:marketing' }],
    };
    assert.ok(compareIntakeCandidates(security('high'), marketing()) < 0);
    assert.ok(compareIntakeCandidates(pin, marketing()) < 0);
    assert.ok(compareIntakeCandidates(marketing(), other) < 0);
    assert.ok(compareIntakeCandidates(marketing(), priority) < 0);
  });

  test('jumps past a full cap and a young product head', () => {
    assert.deepEqual(
      compoundingJumpEligible({
        pr: marketing(),
        queueEntries: [
          {
            number: 11,
            position: 1,
            compounding: false,
            state: 'AWAITING_CHECKS',
            enqueuedAt: new Date(now - 60_000).toISOString(),
          },
        ],
        jumpBudget: { count: MAX_JUMPED },
        nowMs: now,
      }),
      { eligible: true, reason: 'marketing-priority' }
    );
    assert.deepEqual(
      compoundingJumpEligible({
        pr: marketing(),
        queueEntries: [],
        nowMs: now,
      }),
      { eligible: true, reason: 'marketing-empty-queue' }
    );
  });

  test('never jumps over a queued security jump, and the head never re-jumps', () => {
    assert.deepEqual(
      compoundingJumpEligible({
        pr: marketing(),
        queueEntries: [
          {
            number: 40,
            position: 1,
            state: 'AWAITING_CHECKS',
            enqueuedAt: new Date(now - 60_000).toISOString(),
            compounding: true,
            securityJump: true,
          },
        ],
        nowMs: now,
      }),
      { eligible: false, reason: 'marketing-behind-security-jump' }
    );
    assert.deepEqual(
      compoundingJumpEligible({
        pr: marketing(30),
        queueEntries: [
          {
            number: 30,
            position: 1,
            state: 'AWAITING_CHECKS',
            enqueuedAt: new Date(now - 60_000).toISOString(),
            compounding: false,
            securityJump: false,
          },
        ],
        nowMs: now,
      }),
      { eligible: false, reason: 'already-head' }
    );
  });

  test('priority:marketing alone is still not a jump candidate', () => {
    assert.equal(
      compoundingJumpEligible({
        pr: { number: 5, labels: [{ name: 'priority:marketing' }] },
        queueEntries: [],
        nowMs: now,
      }).reason,
      'not-compounding'
    );
  });
});
