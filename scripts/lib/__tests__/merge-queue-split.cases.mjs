import { describe, expect, it } from 'vitest';
import { collect } from '../../merge-queue-speed.mjs';
import { digestBlock, summarize } from '../merge-queue-speed.mjs';
import {
  failureSignatures,
  intervalUnion,
  requiredGreenAt,
  stratifiedMinutes,
  summarizeSplit,
} from '../merge-queue-split.mjs';
import { listMergeGroupRuns } from '../merge-queue-split-collect.mjs';

const NOW = Date.UTC(2026, 11, 18, 20, 0, 0);
const at = minutesAgo => new Date(NOW - minutesAgo * 60_000).toISOString();
const sha = n => n.toString(16).padStart(40, '0');
const REQUIRED = [
  'Company guards',
  'Fork PR Gate',
  'Migration Guard',
  'PR Ready',
];
const run = (id, name, head, conclusion, startAgo, endAgo) => ({
  id,
  name,
  head_sha: sha(head),
  status: 'completed',
  conclusion,
  created_at: at(startAgo),
  run_started_at: at(startAgo),
  updated_at: at(endAgo),
});
const job = (name, conclusion, startAgo, endAgo) => ({
  name,
  conclusion,
  started_at: at(startAgo),
  completed_at: at(endAgo),
});
const mergedPr = (number, mergedAgo, addsAgo, headChecks = null) => ({
  number,
  baseRefName: 'main',
  mergedAt: at(mergedAgo),
  enqueuedAt: addsAgo.map(at),
  admissionCount: addsAgo.length,
  headChecks,
});
const check = (conclusion, endAgo) => ({ conclusion, completedAt: at(endAgo) });

function fixture() {
  // Group 1 merged; group 2 failed CI on a non-required job while PR Ready
  // passed (HEADGREEN: a failed workflow, not a failed gate); group 3 failed
  // PR Ready and Company guards on the same signal; group 4 was cancelled.
  const ci = [
    run(1, 'CI', 1, 'success', 100, 90),
    run(2, 'CI', 2, 'failure', 80, 70),
    run(3, 'CI', 3, 'failure', 60, 50),
    run(4, 'CI', 4, 'cancelled', 40, 30),
    run(5, 'CI', 5, 'success', 2000, 1990),
  ];
  const jobs = {
    1: [job('PR Ready', 'success', 100, 90), job('Lint', 'success', 100, 95)],
    2: [job('DB tests', 'failure', 80, 75), job('PR Ready', 'success', 80, 70)],
    3: [
      job('DB tests', 'failure', 60, 55),
      job('ci-fast (structural web)', 'failure', 60, 55),
      job('PR Ready', 'failure', 60, 50),
    ],
    // A cancelled group fails its aggregate closed; that is not a gate failure.
    4: [
      job('Unit', 'cancelled', 40, 30),
      job('Lint', 'success', 40, 30),
      job('PR Ready', 'failure', 40, 30),
    ],
  };
  return {
    groupRuns: ci,
    sampledGroupJobs: ci.slice(0, 4).map(r => ({ run: r, jobs: jobs[r.id] })),
    mergeGroupRuns: [
      ...ci,
      run(11, 'Company Guards', 1, 'success', 100, 98),
      run(12, 'Company Guards', 2, 'success', 80, 78),
      run(13, 'Company Guards', 3, 'failure', 60, 58),
      run(14, 'Company Guards', 4, 'cancelled', 40, 39),
      run(15, 'PR Size Guard', 1, 'success', 100, 99),
    ],
    requiredContexts: REQUIRED,
    removals: [
      { pr: 7, createdAt: at(50), reason: 'FAILED_CHECKS' },
      { pr: 8, createdAt: at(30), reason: ' merge conflict ' },
      { pr: 1, createdAt: at(89), reason: 'MERGED' },
      { pr: 7, createdAt: at(3000), reason: 'FAILED_CHECKS' },
    ],
    mergedPrs: [
      mergedPr(1, 89, [130, 110], {
        'PR Ready': [check('FAILURE', 125), check('SUCCESS', 115)],
        'Company guards': [check('SUCCESS', 112)],
        'Migration Guard': [check('SKIPPED', 114)],
        'Fork PR Gate': [check('SUCCESS', 113)],
      }),
      mergedPr(2, 89, [120], { 'PR Ready': [check('SUCCESS', 125)] }),
      mergedPr(3, 600, []),
    ],
    mergedCounts: { '6h': 3, '24h': 12, '7d': 84 },
    escapes: {
      schema: 'jovie-review-escapes/v1',
      windowDays: 30,
      escapedPrs: 12,
      escapeRate: 0.0139,
    },
    now: NOW,
    complete: {
      groupRuns: true,
      jobs: true,
      mergeGroupRuns: true,
      removals: true,
      mergedPrs: true,
    },
  };
}

describe('split merge-queue metrics (JOV-17606)', () => {
  it('keeps failed workflows, failed required gates and ejections separate', () => {
    const s = summarizeSplit(fixture());
    expect(s.failedWorkflows).toEqual({
      total: 3,
      byWorkflow: {
        CI: { runs: 4, failed: 2, cancelled: 1 },
        'Company Guards': { runs: 4, failed: 1, cancelled: 1 },
        'PR Size Guard': { runs: 1, failed: 0, cancelled: 0 },
      },
    });
    expect(s.failedRequiredGates).toEqual({
      requiredContexts: REQUIRED,
      total: 2,
      estimated: false,
      byContext: {
        'Company guards': { basis: 'workflow-run', runs: 4, failed: 1 },
        'PR Ready': {
          basis: 'ci-job-sample',
          sampledFailedRuns: 2,
          failedInSample: 1,
          failed: 1,
        },
      },
      unobserved: ['Fork PR Gate', 'Migration Guard'],
    });
    expect(s.ejections).toEqual({
      total: 2,
      prs: 2,
      byReason: { failed_checks: 1, merge_conflict: 1 },
      mergedRemovalsExcluded: 1,
    });
  });

  it('counts invalidated speculative work and the north star from merge-group minutes', () => {
    const s = summarizeSplit(fixture());
    expect(s.invalidatedWork).toMatchObject({
      cancelledGroups: 1,
      jobMinutes: 31,
      estimated: false,
    });
    // CI job-minutes 15 + 15 + 20 + 30, plus 8 wall minutes of other workflows.
    expect(s.northStar).toMatchObject({
      verifiedMerges: 2,
      runnerMinutes: 88,
      estimated: false,
      verifiedMergesPer1000RunnerMinutes: 22.73,
      constraints: {
        timeToLandFinalP50Seconds: 1260,
        escapedRegressions: {
          windowDays: 30,
          escapedPrs: 12,
          escapeRate: 0.0139,
        },
      },
    });
  });

  it('estimates sampled minutes by conclusion and refuses an unsampled stratum', () => {
    const a = run(1, 'CI', 1, 'success', 30, 20);
    const b = run(2, 'CI', 2, 'success', 30, 20);
    const c = run(3, 'CI', 3, 'failure', 30, 20);
    const sampled = [{ run: a, jobs: [job('x', 'success', 30, 20)] }];
    expect(stratifiedMinutes([a, b], sampled)).toMatchObject({
      minutes: 20,
      estimated: true,
    });
    expect(stratifiedMinutes([a, b, c], sampled).minutes).toBeNull();
  });

  it('de-duplicates failure signatures and drops repeated aggregators', () => {
    expect(summarizeSplit(fixture()).rootCauses).toMatchObject({
      failedCiGroups: 2,
      sampledFailedCiGroups: 2,
      sampledFailedGroupsWithoutGateFailure: 1,
      upperBound: 2,
      lowerBound: 1,
    });
    expect(
      failureSignatures([
        ['DB tests', 'PR Ready'],
        ['PR Ready', 'DB tests'],
        ['Unit'],
        ['PR Ready'],
      ])
    ).toMatchObject({
      upperBound: 3,
      lowerBound: 3,
      top: [
        { checks: ['DB tests'], groups: 2 },
        { checks: ['PR Ready'], groups: 1 },
        { checks: ['Unit'], groups: 1 },
      ],
    });
  });

  it('measures time to land and green-to-queue only from provable evidence', () => {
    const s = summarizeSplit(fixture());
    expect(s.timeToLand.fromFinalAdmissionSeconds).toEqual({
      n: 2,
      p50: 1260,
      p90: 1860,
    });
    expect(s.greenToQueueSeconds).toMatchObject({ n: 1, p50: 120, unknown: 1 });
    const two = ['Company guards', 'PR Ready'];
    expect(
      requiredGreenAt({ 'PR Ready': [check('SUCCESS', 5)] }, two)
    ).toBeNull();
    expect(
      requiredGreenAt(
        {
          'PR Ready': [check('SUCCESS', 9), check('FAILURE', 5)],
          'Company guards': [check('SUCCESS', 4)],
        },
        two
      )
    ).toBeNull();
    expect(
      requiredGreenAt(
        {
          'pr ready': [check('SUCCESS', 5)],
          'Company guards': [check('SUCCESS', 4)],
        },
        two
      )
    ).toBe(Date.parse(at(4)));
  });

  it('reports rolling and backlogged throughput', () => {
    const s = summarizeSplit(fixture());
    expect(s.throughput.windows).toEqual({
      '6h': { merges: 3, perHour: 0.5 },
      '24h': { merges: 12, perHour: 0.5 },
      '7d': { merges: 84, perHour: 0.5 },
    });
    // Four 10-minute CI groups plus a 2-minute merge tolerance each: 48 min.
    expect(s.throughput.backlogged).toMatchObject({
      hours: 0.8,
      merges: 2,
      perHour: 2.5,
    });
    expect(
      intervalUnion(
        [
          [0, 10],
          [5, 20],
          [30, 40],
        ],
        0,
        35
      )
    ).toEqual({
      ms: 25,
      intervals: [
        [0, 20],
        [30, 35],
      ],
    });
  });

  it('returns null, never zero, when evidence is incomplete', () => {
    const s = summarizeSplit({
      ...fixture(),
      mergeGroupRuns: null,
      removals: null,
      requiredContexts: null,
      mergedCounts: null,
      complete: {
        groupRuns: false,
        jobs: false,
        mergeGroupRuns: false,
        removals: false,
        mergedPrs: false,
      },
    });
    expect(s.failedWorkflows.total).toBeNull();
    expect(s.failedRequiredGates.total).toBeNull();
    expect(s.ejections.total).toBeNull();
    expect(s.invalidatedWork.jobMinutes).toBeNull();
    expect(s.rootCauses.upperBound).toBeNull();
    expect(s.northStar.runnerMinutes).toBeNull();
    expect(s.northStar.verifiedMergesPer1000RunnerMinutes).toBeNull();
    expect(s.timeToLand.fromFinalAdmissionSeconds.p50).toBeNull();
    expect(s.greenToQueueSeconds.p50).toBeNull();
    expect(s.throughput.windows['7d'].perHour).toBeNull();
    expect(s.throughput.backlogged.perHour).toBeNull();
  });

  it('adds the split digest only when the snapshot carries split metrics', () => {
    const base = summarize({
      now: NOW,
      collection: { status: 'collected', collectionId: 'c' },
    });
    expect(digestBlock(base, { now: NOW })).not.toHaveProperty('split');
    const withSplit = { ...base, split: summarizeSplit(fixture()) };
    expect(digestBlock(withSplit, { now: NOW }).split).toEqual({
      verifiedMergesPer1000RunnerMinutes: 22.73,
      failedWorkflows: 3,
      failedRequiredGates: 2,
      ejections: 2,
      invalidatedJobMinutes: 31,
      rootCauses: 1,
      timeToLandFinalP50Seconds: 1260,
      greenToQueueP50Seconds: 120,
    });
  });

  it('collects split inputs within bounded reads', () => {
    const calls = [];
    const ciRun = { ...run(1, 'CI', 1, 'success', 100, 90), run_attempt: 1 };
    const guardRun = run(11, 'Company Guards', 1, 'success', 100, 98);
    const gh = args => {
      calls.push(args[0]);
      if (args[0] === 'graphql') {
        const query = args[2];
        if (query.includes('checkSuites('))
          return {
            data: {
              repository: {
                g0: {
                  checkSuites: {
                    totalCount: 1,
                    nodes: [
                      {
                        r0: {
                          nodes: [
                            { conclusion: 'SUCCESS', completedAt: at(115) },
                          ],
                        },
                      },
                    ],
                  },
                  status: null,
                },
              },
            },
          };
        if (query.includes('REMOVED_FROM_MERGE_QUEUE_EVENT'))
          return {
            data: {
              search: {
                pageInfo: { hasNextPage: false },
                nodes: [
                  {
                    number: 9,
                    timelineItems: {
                      filteredCount: 2,
                      nodes: [
                        { createdAt: at(10), reason: 'FAILED_CHECKS' },
                        { createdAt: at(80), reason: 'MERGED' },
                      ],
                    },
                  },
                ],
              },
            },
          };
        if (query.includes('w7d'))
          return {
            data: {
              w6h: { issueCount: 1 },
              w24h: { issueCount: 1 },
              w7d: { issueCount: 7 },
            },
          };
        const admitted = { nodes: [{ createdAt: at(110) }] };
        return {
          data: {
            search: {
              issueCount: 1,
              pageInfo: { hasNextPage: false },
              nodes: [
                {
                  number: 9,
                  baseRefName: 'main',
                  createdAt: at(300),
                  mergedAt: at(80),
                  headRefName: 'feat',
                  headRefOid: sha(99),
                  repository: { databaseId: 1 },
                  headRepository: { databaseId: 1 },
                  firstAdmission: admitted,
                  timelineItems: { totalCount: 1, ...admitted },
                },
              ],
            },
          },
        };
      }
      if (args[0].startsWith('repos/x/y/rules/'))
        return [
          {
            type: 'required_status_checks',
            parameters: { required_status_checks: [{ context: 'PR Ready' }] },
          },
        ];
      if (args[0].includes('/jobs?'))
        return { jobs: [job('PR Ready', 'success', 100, 90)], total_count: 1 };
      if (args[0].includes('/activity?')) return [];
      if (args[0].includes('/actions/runs?event=merge_group'))
        return { workflow_runs: [ciRun, guardRun], total_count: 2 };
      if (args[0].includes('/actions/workflows/ci.yml/'))
        return { workflow_runs: [ciRun], total_count: 1 };
      return { workflow_runs: [], total_count: 0 };
    };
    const s = collect({
      gh,
      repo: 'x/y',
      now: NOW,
      hours: 24,
      maxJobs: 1,
      split: true,
    });
    // 2 run lists, 1 job page, 1 merged search, 1 Activity read, ruleset,
    // 12 two-hour merge_group slices, 1 head-check batch, 1 removal page, 1 count.
    expect(calls.length).toBe(21);
    expect(s.split.failedRequiredGates).toMatchObject({
      requiredContexts: ['PR Ready'],
      total: 0,
    });
    expect(s.split.northStar).toMatchObject({
      verifiedMerges: 1,
      runnerMinutes: 12,
      verifiedMergesPer1000RunnerMinutes: 83.33,
    });
    expect(s.split.ejections).toMatchObject({
      total: 1,
      prs: 1,
      mergedRemovalsExcluded: 1,
    });
    expect(s.split.greenToQueueSeconds).toMatchObject({ n: 1, p50: 300 });
    expect(s.split.throughput.windows['7d']).toEqual({
      merges: 7,
      perHour: 0.04,
    });
  });

  it('halves merge_group run slices that overflow the 1,000-result list cap', () => {
    const ranges = [];
    const coreGh = ([path]) => {
      const range = decodeURIComponent(path.match(/created=([^&]+)/)[1]);
      ranges.push(range);
      const [a, b] = range.split('..').map(Date.parse);
      if (b - a > 3_600_000) return { workflow_runs: [], total_count: 1500 };
      return {
        workflow_runs: [{ id: a, run_attempt: 1 }],
        total_count: 1,
      };
    };
    const listed = listMergeGroupRuns(coreGh, 'x/y', NOW, 2);
    expect(ranges).toHaveLength(3);
    expect(listed).toMatchObject({ complete: true });
    expect(listed.runs).toHaveLength(2);
    const capped = listMergeGroupRuns(
      () => ({ workflow_runs: [], total_count: 1000 }),
      'x/y',
      NOW,
      0.25
    );
    expect(capped.complete).toBe(false);
  });
});
