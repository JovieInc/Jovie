import { describe, expect, it } from 'vitest';
import {
  describeMetric,
  GREEN_NOT_QUEUED_CONTEXT,
  measureGreenNotQueued,
  normalizeRosterNode,
  repairTargets,
  runGreenNotQueued,
} from '../green-not-queued.mjs';
import {
  isRetryableQueueRemoval,
  manualRemovalReleased,
} from '../merge-queue-ejection-reenrollment.mjs';

const blocking = new Set([
  'hold',
  'gated',
  'incident',
  'queue-deferred',
  'queue-poison',
  'lane-fix-red',
]);
const now = Date.parse('2026-12-19T18:15:10Z');
const removal = (
  createdAt,
  reason,
  login = 'github-merge-queue',
  type = 'Bot'
) => ({
  __typename: 'RemovedFromMergeQueueEvent',
  createdAt,
  reason,
  actor: { __typename: type, login },
});
const node = (number, extra = {}) => ({
  number,
  isDraft: false,
  isCrossRepository: false,
  isInMergeQueue: false,
  mergeStateStatus: 'CLEAN',
  headRefOid: String(number).padStart(40, 'a'),
  labels: { nodes: (extra.labels ?? []).map(name => ({ name })) },
  commits: {
    nodes: [
      {
        commit: { committedDate: extra.committedAt ?? '2026-12-18T07:15:14Z' },
      },
    ],
  },
  timelineItems: { nodes: extra.removals ?? [] },
  ...extra.fields,
});

// The 2026-12-19 18:15Z push-to-main sweep (run 50522236602) and live timelines.
const roster = [
  node(28954, {
    removals: [removal('2026-12-18T09:26:02Z', 'checks_timed_out')],
  }),
  node(29152, {
    labels: ['lane-fix-red'],
    committedAt: '2026-12-19T03:59:52Z',
    removals: [removal('2026-12-19T04:25:58Z', 'manual', 'jovie-bot')],
  }),
  node(28703, {
    committedAt: '2026-12-16T00:00:00Z',
    removals: ['03:06', '03:23', '03:30'].map(t =>
      removal(`2026-12-17T${t}:00Z`, 'failed_checks')
    ),
  }),
  node(28739, { removals: [removal('2026-12-18T10:00:00Z', 'failed_checks')] }),
  node(29345, { fields: { mergeStateStatus: 'BLOCKED' } }),
  node(29999, { fields: { isDraft: true } }),
  node(29500, { committedAt: '2026-12-19T18:13:00Z' }),
  node(29400, { committedAt: '2026-12-19T17:00:00Z' }),
].map(normalizeRosterNode);
const receipts = [
  {
    pr: 28954,
    decision: 'skip',
    reason:
      'head-unchanged-since-removal:checks_timed_out:removed-without-recovery-intent',
  },
  { pr: 29152, decision: 'skip', reason: 'blocking-label:lane-fix-red' },
  {
    pr: 28703,
    decision: 'skip',
    reason:
      'head-unchanged-since-removal:failed_checks:removed-without-recovery-intent',
  },
  { pr: 28739, decision: 'held', reason: 'revision-retry-exhausted' },
  { pr: 29400, decision: 'error', reason: 'Something went wrong' },
];

describe('green but not queued', () => {
  const metric = measureGreenNotQueued({ roster, receipts, blocking, now });
  const byPr = Object.fromEntries(metric.rows.map(row => [row.pr, row]));

  it('names every rule hold and leaves the rest unexplained', () => {
    expect(byPr[29152]).toMatchObject({
      named: true,
      reason: 'blocking-label:lane-fix-red',
    });
    expect(byPr[28703]).toMatchObject({
      named: true,
      reason: 'reenroll-cap-exhausted:3x',
    });
    expect(byPr[28739]).toMatchObject({
      named: true,
      reason: 'held:revision-retry-exhausted',
    });
    expect(byPr[28954]).toMatchObject({
      named: false,
      reason: 'unreleased-removal:checks_timed_out',
      pastSla: true,
    });
    expect(byPr[29400]).toMatchObject({
      named: false,
      reason: 'enqueue-error:Something went wrong',
      pastSla: true,
    });
    expect(byPr[29500]).toMatchObject({
      named: false,
      reason: 'no-decision',
      pastSla: false,
    });
    expect(byPr[29345]).toBeUndefined();
    expect(byPr[29999]).toBeUndefined();
    expect(metric).toMatchObject({
      count: 6,
      named: 3,
      unexplained: 3,
      unexplainedPastSla: 2,
    });
  });

  it('excludes PRs already in the live queue and orders oldest first', () => {
    const queuedMetric = measureGreenNotQueued({
      roster,
      receipts,
      blocking,
      now,
      queued: new Set([28954]),
    });
    expect(queuedMetric.rows.map(row => row.pr)).not.toContain(28954);
    expect(metric.rows[0].ageS).toBeGreaterThanOrEqual(metric.rows.at(-1).ageS);
  });

  it('names a person dequeue and a fresh re-enroll dwell', () => {
    const rows = measureGreenNotQueued({
      roster: [
        node(1, {
          removals: [
            removal('2026-12-19T10:00:00Z', 'manual', 'itstimwhite', 'User'),
          ],
        }),
        node(2, {
          removals: [removal('2026-12-19T18:13:00Z', 'failed_checks')],
        }),
        node(3, {
          removals: [removal('2026-12-19T10:00:00Z', 'failed_checks')],
        }),
      ].map(normalizeRosterNode),
      receipts: [
        {
          pr: 3,
          decision: 'skip',
          reason:
            'head-unchanged-since-removal:failed_checks:revision-failed-at-head',
        },
      ],
      blocking,
      now,
    }).rows;
    expect(rows.map(row => [row.pr, row.reason])).toEqual([
      [1, 'human-dequeued:itstimwhite'],
      [3, 'merge-group-failed:revision-failed-at-head'],
      [2, 'reenroll-dwell'],
    ]);
  });

  it('names the Dec 23 waits that were policy, not misses (#29592, #29537, #29585)', () => {
    const at = '2026-12-23T23:15:16Z';
    const rows = measureGreenNotQueued({
      roster: [
        node(29592, {
          committedAt: '2026-12-23T22:29:48Z',
          removals: [removal('2026-12-23T23:04:36Z', 'failed_checks')],
        }),
        node(29537, {
          labels: ['lane-fix-conflict'],
          committedAt: '2026-12-23T04:19:00Z',
          removals: [removal('2026-12-23T05:38:14Z', 'manual', 'jovie-bot')],
        }),
        node(29585, { committedAt: '2026-12-23T22:58:00Z' }),
      ].map(normalizeRosterNode),
      receipts: [
        {
          pr: 29592,
          decision: 'skip',
          reason:
            'head-unchanged-since-removal:failed_checks:removed-without-recovery-intent+failure-deferred',
        },
        {
          pr: 29537,
          decision: 'skip',
          reason:
            'head-unchanged-since-removal:manual:removed-without-recovery-intent',
        },
        {
          pr: 29585,
          decision: 'skip',
          reason: 'merge-state-not-admissible:BLOCKED',
          at: '2026-12-23T23:14:30Z',
        },
      ],
      blocking,
      now: Date.parse(at),
    }).rows;
    const byNumber = Object.fromEntries(rows.map(row => [row.pr, row]));
    expect(byNumber[29592]).toMatchObject({
      named: true,
      reason:
        'merge-group-failed:removed-without-recovery-intent+failure-deferred',
    });
    expect(byNumber[29537]).toMatchObject({
      named: true,
      reason: 'lane-dequeue:lane-fix-conflict',
    });
    expect(byNumber[29585]).toMatchObject({
      named: false,
      reason: 'state-changed-after-read:merge-state-not-admissible:BLOCKED',
      pastSla: false,
    });
    expect(byNumber[29585].ageS).toBeLessThan(60);
  });

  it('dates a just-readied head from ready_for_review, not its commit (#30001)', () => {
    const [row] = measureGreenNotQueued({
      roster: [
        normalizeRosterNode({
          ...node(30001, { committedAt: '2026-12-26T23:23:43Z' }),
          ready: { nodes: [{ createdAt: '2026-12-26T23:42:03Z' }] },
        }),
      ],
      receipts: [],
      blocking,
      now: Date.parse('2026-12-26T23:42:12Z'),
    }).rows;
    expect(row).toMatchObject({
      pr: 30001,
      named: false,
      reason: 'no-decision',
      ageS: 9,
      pastSla: false,
    });
  });

  it('repairs only unexplained heads past the SLA, bounded and oldest first', () => {
    expect(repairTargets(metric)).toEqual([28954, 29400]);
    expect(repairTargets(metric, 1)).toEqual([28954]);
    expect(describeMetric(metric).length).toBeLessThanOrEqual(140);
    expect(describeMetric(metric)).toMatch(
      /^green-not-queued=6 unexplained=3 \(past 5m: 2\) named=3/
    );
  });

  it('publishes a success status on main, warns and dispatches the repairs', async () => {
    const calls = [];
    const logs = [];
    const graphql = async (query, variables) => {
      if (query.includes('mergeQueue')) {
        return {
          repository: {
            mergeQueue: {
              entries: { pageInfo: { hasNextPage: false }, nodes: [] },
            },
          },
        };
      }
      expect(variables.after).toBeNull();
      return {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              node(28954, {
                removals: [removal('2026-12-18T09:26:02Z', 'checks_timed_out')],
              }),
            ],
          },
        },
      };
    };
    const result = await runGreenNotQueued({
      owner: 'JovieInc',
      repo: 'Jovie',
      graphql,
      rest: async (...args) => calls.push(['rest', ...args]),
      dispatch: async number => calls.push(['dispatch', number]),
      mainSha: 'c'.repeat(40),
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      receipts: [],
      blocking,
      now,
      log: line => logs.push(line),
    });
    expect(result.repaired).toEqual([28954]);
    expect(calls[0]).toEqual([
      'rest',
      'POST',
      `repos/JovieInc/Jovie/statuses/${'c'.repeat(40)}`,
      expect.objectContaining({
        state: 'success',
        context: GREEN_NOT_QUEUED_CONTEXT,
      }),
    ]);
    expect(calls[1]).toEqual(['dispatch', 28954]);
    expect(
      logs.some(line =>
        line.startsWith(
          '::warning title=Green PR not queued without a named hold::#28954'
        )
      )
    ).toBe(true);
  });

  it('dry run measures without dispatching', async () => {
    const calls = [];
    await runGreenNotQueued({
      owner: 'JovieInc',
      repo: 'Jovie',
      graphql: async query =>
        query.includes('mergeQueue')
          ? {
              repository: {
                mergeQueue: {
                  entries: { pageInfo: { hasNextPage: false }, nodes: [] },
                },
              },
            }
          : {
              repository: {
                pullRequests: {
                  pageInfo: { hasNextPage: false },
                  nodes: [node(5, { committedAt: '2026-12-19T10:00:00Z' })],
                },
              },
            },
      rest: async () => {},
      dispatch: async number => calls.push(number),
      mainSha: 'c'.repeat(40),
      runUrl: '',
      receipts: [],
      blocking,
      now,
      log: () => {},
      dryRun: true,
    });
    expect(calls).toEqual([]);
  });
});

describe('JOV-17667 enroll misses', () => {
  it('re-enrolls the first native timeout on a head, never a repeat (#28954, #29069)', () => {
    expect(
      isRetryableQueueRemoval({ reason: 'checks_timed_out', removalsOnHead: 1 })
    ).toBe(true);
    expect(
      isRetryableQueueRemoval({ reason: 'checks_timed_out', removalsOnHead: 2 })
    ).toBe(false);
    expect(
      isRetryableQueueRemoval({ reason: 'failed_checks', removalsOnHead: 5 })
    ).toBe(true);
    expect(
      isRetryableQueueRemoval({
        reason: 'manual',
        actor: { __typename: 'User', login: 'tim' },
        removalsOnHead: 0,
      })
    ).toBe(false);
  });

  it('treats a cleared lane-fix-conflict as the release of the bot dequeue (#29161)', () => {
    const lastRemoval = '2026-12-19T00:31:45Z';
    const releases = [
      {
        createdAt: '2026-12-19T01:30:31Z',
        label: { name: 'lane-fix-conflict' },
      },
    ];
    const bot = { __typename: 'Bot', login: 'jovie-bot' };
    expect(
      manualRemovalReleased({
        lastRemoval,
        removalActor: bot,
        releases,
        blocking,
      })
    ).toBe(true);
    expect(
      manualRemovalReleased({
        lastRemoval,
        removalActor: { __typename: 'User', login: 'itstimwhite' },
        releases,
        blocking,
      })
    ).toBe(false);
    expect(
      manualRemovalReleased({
        lastRemoval,
        removalActor: bot,
        releases: [
          {
            createdAt: '2026-12-19T00:00:00Z',
            label: { name: 'lane-fix-conflict' },
          },
        ],
        blocking,
      })
    ).toBe(false);
    expect(
      manualRemovalReleased({
        lastRemoval,
        removalActor: { __typename: 'User', login: 'itstimwhite' },
        releases: [
          { createdAt: '2026-12-19T01:30:31Z', label: { name: 'hold' } },
        ],
        blocking,
      })
    ).toBe(true);
    expect(
      manualRemovalReleased({
        lastRemoval,
        removalActor: bot,
        releases: [
          {
            createdAt: '2026-12-19T01:30:31Z',
            label: { name: 'lane-fix-stale' },
          },
        ],
        blocking,
      })
    ).toBe(false);
  });
});
