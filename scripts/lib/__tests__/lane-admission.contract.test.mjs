import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  inRepair,
  isDraftAt,
  isOpenAt,
  laneBudget,
  laneHealth,
  lanePriority,
  laneStats,
  normalizePr,
  openLaneAdmission,
  ownOutcomes,
  queueLaneAdmission,
  readLaneSnapshot,
  readoutRows,
} from '../lane-admission.mjs';
import { capAdmission } from '../open-pr-cap.mjs';
import {
  at,
  failed,
  HOUR,
  landed,
  NOW,
  prNode,
  snapshotGraphql,
} from './fixtures/lane-admission-nodes.mjs';

const norm = nodes => nodes.map(n => normalizePr(n, NOW));
const health = nodes => laneHealth(norm(nodes), { now: NOW });

describe('attribution', () => {
  test('merged is a pass and an own ejection a failure; manual and conflict removals do not count', () => {
    const pr = normalizePr(
      prNode(1, {
        events: [
          ['removed', 5, 'failed_checks'],
          ['removed', 4, 'checks_timed_out'],
          ['removed', 3, 'manual'],
          ['removed', 2, 'merge_conflict'],
          ['removed', 1, 'merged'],
        ],
      }),
      NOW
    );
    assert.deepEqual(
      ownOutcomes(pr).map(o => o.pass),
      [false, false, true]
    );
  });

  test('outcomes outside the 24h window are ignored', () => {
    const h = health([failed(1, 'ios', 30), landed(2, 'ios', 2)]);
    assert.deepEqual([h.lanes.ios.pass, h.lanes.ios.fail], [1, 0]);
  });
});

describe('budget', () => {
  test('a quiet healthy lane widens to its demand: fifty open marketing PRs admit the next', () => {
    const open = Array.from({ length: 50 }, (_, i) =>
      prNode(100 + i, { lane: 'marketing' })
    );
    const verdict = openLaneAdmission({ lane: 'marketing' }, health(open));
    assert.equal(verdict.allowed, true);
    assert.equal(verdict.count, 50);
  });

  test('a churning lane narrows below its own open count', () => {
    const nodes = [
      landed(1, 'ios', 20),
      landed(2, 'ios', 18),
      ...[3, 4, 5, 6, 7, 8].map((n, i) => failed(n, 'ios', 10 - i)),
      ...[9, 10, 11, 12].map(n => prNode(n, { lane: 'ios' })),
    ];
    const verdict = openLaneAdmission({ lane: 'ios' }, health(nodes));
    assert.equal(verdict.allowed, false);
    assert.equal(verdict.reason, 'lane-budget');
    assert.match(
      verdict.message,
      /^lane-budget: 10 non-draft open PRs in the ios lane/
    );
    assert.match(verdict.message, /other lanes are not affected/);
  });

  test('every PR waiting on repair takes a slot, and the floor is one', () => {
    const base = { landed: 3, open: [1, 2], passRate: 0.8 };
    assert.equal(laneBudget({ ...base, repairBacklog: 0 }), 6);
    assert.equal(laneBudget({ ...base, repairBacklog: 2 }), 4);
    assert.equal(laneBudget({ ...base, repairBacklog: 20 }), 1);
  });

  test('a churning lane never holds another: marketing admission is identical with or without a churning macOS lane', () => {
    const marketing = [
      landed(1, 'marketing', 3),
      prNode(2, { lane: 'marketing' }),
    ];
    const macos = [
      ...Array.from({ length: 25 }, (_, i) =>
        prNode(100 + i, { lane: 'macos' })
      ),
      ...Array.from({ length: 6 }, (_, i) => failed(200 + i, 'macos', 6 - i)),
    ];
    const alone = openLaneAdmission({ lane: 'marketing' }, health(marketing));
    const beside = openLaneAdmission(
      { lane: 'marketing' },
      health([...marketing, ...macos])
    );
    assert.deepEqual(beside, alone);
    assert.equal(beside.allowed, true);
    assert.equal(
      openLaneAdmission({ lane: 'macos' }, health([...marketing, ...macos]))
        .allowed,
      false
    );
  });

  test('the subject never counts against itself, and drafts never count', () => {
    const nodes = [
      prNode(1, { lane: 'ci' }),
      prNode(2, { lane: 'ci', isDraft: true }),
    ];
    const h = health(nodes);
    assert.equal(openLaneAdmission({ number: 1, lane: 'ci' }, h).count, 0);
    assert.equal(openLaneAdmission({ lane: 'ci' }, h).count, 1);
  });

  test('a lane with no PRs at all gets a budget of one', () => {
    assert.equal(laneStats(health([]), 'ios').budget, 1);
    assert.equal(openLaneAdmission({ lane: 'ios' }, health([])).allowed, true);
  });
});

describe('repair and time', () => {
  test('an own ejection without a new head is in repair; a new head or re-entry clears it', () => {
    assert.equal(inRepair(normalizePr(failed(1, 'web', 2), NOW)), true);
    assert.equal(
      inRepair(normalizePr(failed(1, 'web', 2, { commitAt: at(1) }), NOW)),
      false
    );
    assert.equal(
      inRepair(normalizePr(prNode(1, { labels: ['lane-fix-red'] }), NOW)),
      true
    );
    const reentered = prNode(1, {
      events: [
        ['removed', 3, 'failed_checks'],
        ['added', 2],
      ],
      commitAt: at(5),
    });
    assert.equal(inRepair(normalizePr(reentered, NOW)), false);
  });

  test('replays open and draft state at a past instant', () => {
    const pr = normalizePr(
      prNode(1, {
        createdAt: at(10),
        isDraft: false,
        events: [
          ['ready', 8],
          ['draft', 6],
          ['ready', 4],
        ],
      }),
      NOW
    );
    assert.deepEqual(
      [9, 7, 5, 3].map(h => isDraftAt(pr, NOW - h * HOUR)),
      [true, false, true, false]
    );
    assert.equal(isOpenAt(pr, NOW - 11 * HOUR), false);
    const merged = normalizePr(landed(2, 'web', 2), NOW);
    assert.deepEqual(
      [isOpenAt(merged, NOW - 3 * HOUR), isOpenAt(merged, NOW)],
      [true, false]
    );
  });
});

describe('queue isolation', () => {
  const churningIos = [
    failed(1, 'ios', 3),
    failed(2, 'ios', 2),
    prNode(3, { lane: 'ios', inQueue: true }),
  ];

  test('a churning lane keeps one probe in the queue', () => {
    const verdict = queueLaneAdmission(
      { number: 4, lane: 'ios' },
      health(churningIos)
    );
    assert.equal(verdict.reason, 'lane-churning');
    assert.match(verdict.message, /#3 is its probe/);
    assert.equal(
      queueLaneAdmission({ number: 3, lane: 'ios' }, health(churningIos))
        .allowed,
      true
    );
  });

  test.each([
    'prod-blocking',
    'compounding',
    'security-fast-track',
    'golden-path',
    'production-promotion',
    'merge-queue',
    'lane-admission',
  ])('%s skips both lane budgets', name => {
    const priority = lanePriority({ labels: { nodes: [{ name }] } });
    assert.equal(priority, name);
    assert.equal(
      capAdmission(
        { number: 4, labels: [name], files: ['apps/ios/App.swift'] },
        snapshotGraphql({ open: churningIos }),
        { now: NOW }
      ).allowed,
      true
    );
    assert.equal(
      queueLaneAdmission(
        { number: 4, lane: 'ios', priority },
        health(churningIos)
      ).allowed,
      true
    );
  });

  test('another lane is admitted while ios churns', () => {
    assert.equal(
      queueLaneAdmission({ number: 9, lane: 'marketing' }, health(churningIos))
        .allowed,
      true
    );
  });

  test('a healthy lane is not limited to one probe', () => {
    const nodes = [
      landed(1, 'web', 3),
      prNode(2, { lane: 'web', inQueue: true }),
    ];
    assert.equal(
      queueLaneAdmission({ number: 5, lane: 'web' }, health(nodes)).allowed,
      true
    );
  });

  test('a repeat offender goes to its repair lane until it has a new head', () => {
    const offender = prNode(7, {
      lane: 'web',
      commitAt: at(6),
      events: [
        ['added', 5],
        ['removed', 4, 'failed_checks'],
        ['added', 3],
        ['removed', 2, 'failed_checks'],
      ],
    });
    const h = health([offender]);
    const verdict = queueLaneAdmission(
      { number: 7, lane: 'web' },
      h,
      normalizePr(offender, NOW)
    );
    assert.equal(verdict.reason, 'lane-repair');
    const fixed = normalizePr(
      {
        ...offender,
        commits: { nodes: [{ commit: { committedDate: at(1) } }] },
      },
      NOW
    );
    assert.equal(
      queueLaneAdmission({ number: 7, lane: 'web' }, h, fixed).allowed,
      true
    );
  });
});

describe('snapshot', () => {
  test('reads open and closed pages into lanes', () => {
    const snapshot = readLaneSnapshot(
      snapshotGraphql({
        open: [prNode(1, { lane: 'ios' })],
        closed: [landed(2, 'web', 1)],
      }),
      { now: NOW }
    );
    assert.deepEqual(
      snapshot.prs.map(p => [p.number, p.lane]),
      [
        [1, 'ios'],
        [2, 'web'],
      ]
    );
  });

  test('returns no lane data when GitHub drops timelines or a field is missing', () => {
    const blind = readLaneSnapshot(
      snapshotGraphql({ closed: [landed(2, 'web', 1)], blindTimelines: true }),
      { now: NOW }
    );
    assert.equal(blind.prs, null);
    assert.ok(blind.open);
    const bare = readLaneSnapshot(
      () => ({
        data: {
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage: false },
              nodes: [{ number: 1, isDraft: false }],
            },
          },
        },
      }),
      { now: NOW }
    );
    assert.equal(bare.prs, null);
    assert.equal(bare.open.nodes.length, 1);
  });

  test('a failed closed-PR read keeps the open count for the flat fallback', () => {
    const open = snapshotGraphql({ open: [prNode(1)] });
    const snapshot = readLaneSnapshot(
      (query, variables) => {
        if (query.includes('search(')) throw new Error('HTTP 502');
        return open(query, variables);
      },
      { now: NOW }
    );
    assert.equal(snapshot.prs, null);
    assert.equal(snapshot.open.nodes.length, 1);
  });

  test('readout lists every requested lane', () => {
    const rows = readoutRows(health([landed(1, 'web', 1)]), ['ios']);
    assert.deepEqual(
      rows.map(r => r.lane),
      ['ios', 'web']
    );
    assert.equal(rows[1].passRate, 1);
  });
});
