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
  priorityRejumpWanted,
  REVERT_LABEL,
  readJumpBudgetFromStatus,
  securityRejumpWanted,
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

describe('marketing re-jump of a tail-queued PR', () => {
  const marketingPr = {
    number: 30,
    labels: [{ name: 'marketing-fast-track' }],
  };
  const plain = { number: 31, labels: [] };

  test('a queued marketing PR moves to the front once', () => {
    const entries = [
      { number: 11, position: 1 },
      { number: 12, position: 2 },
      { number: 30, position: 3 },
    ];
    assert.equal(priorityRejumpWanted(marketingPr, entries), true);
  });

  test('never at the head, never past a security or marketing jump, never for plain PRs', () => {
    assert.equal(
      priorityRejumpWanted(marketingPr, [{ number: 30, position: 1 }]),
      false
    );
    assert.equal(
      priorityRejumpWanted(marketingPr, [
        { number: 40, position: 1, securityJump: true },
        { number: 30, position: 2 },
      ]),
      false
    );
    assert.equal(
      priorityRejumpWanted(marketingPr, [
        { number: 41, position: 1, marketingJump: true },
        { number: 30, position: 2 },
      ]),
      false
    );
    assert.equal(priorityRejumpWanted(marketingPr, []), false);
    assert.equal(
      priorityRejumpWanted(plain, [
        { number: 11, position: 1 },
        { number: 31, position: 2 },
      ]),
      false
    );
  });

  test('security keeps its own rule', () => {
    const entries = [
      { number: 11, position: 1 },
      { number: 20, position: 2 },
    ];
    assert.equal(
      priorityRejumpWanted(security('high'), entries),
      securityRejumpWanted(security('high'), entries)
    );
  });
});
