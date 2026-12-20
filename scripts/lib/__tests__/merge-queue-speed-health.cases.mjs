import { describe, expect, it } from 'vitest';
import { collect } from '../../merge-queue-speed.mjs';
import { summarize } from '../merge-queue-speed.mjs';

const NOW = Date.UTC(2026, 9, 31, 24, 0, 0);
const at = minutesAgo => new Date(NOW - minutesAgo * 60_000).toISOString();
const run = (id, conclusion, minutesAgo, wallMin = 10, extra = {}) => ({
  id,
  status: 'completed',
  conclusion,
  created_at: at(minutesAgo),
  run_started_at: at(minutesAgo),
  updated_at: at(minutesAgo - wallMin),
  ...extra,
});

describe('merge-queue speed evidence health', () => {
  it.each([
    ['unique push', rows => rows, true],
    [
      'branch creation',
      rows => [{ ...rows[0], activity_type: 'branch_creation' }],
      false,
    ],
    [
      'uncaptured force push',
      rows => [{ ...rows[0], activity_type: 'force_push' }],
      false,
    ],
    [
      'same SHA pushed again',
      rows => [...rows, { ...rows[0], id: 2, timestamp: at(19) }],
      false,
    ],
    [
      'different head at merge',
      rows => [
        ...rows,
        { ...rows[0], id: 2, after: rows[0].before, timestamp: at(12) },
      ],
      false,
    ],
    ['tie at merge', rows => [{ ...rows[0], timestamp: at(10) }], false],
    [
      'full Activity page',
      rows =>
        Array.from({ length: 100 }, (_, i) => ({ ...rows[0], id: i + 1 })),
      false,
    ],
    ['missing Activity', () => [], false],
    [
      'failed Activity request',
      () => {
        throw new Error('unavailable');
      },
      false,
    ],
  ])(
    'qualifies exact source push evidence: %s',
    (_label, activity, matched) => {
      const head = 'a'.repeat(40);
      const before = 'b'.repeat(40);
      const ref = 'refs/heads/topic/with-slash';
      const repo = { databaseId: 100 };
      const pr = {
        number: 7,
        baseRefName: 'main',
        createdAt: at(30),
        mergedAt: at(10),
        repository: repo,
        headRepository: repo,
        headRefOid: head,
        headRefName: ref.slice('refs/heads/'.length),
        timelineItems: { nodes: [] },
      };
      const summary = collect({
        repo: 'fixture/repo',
        now: NOW,
        gh([endpoint]) {
          if (endpoint.includes('/activity?')) {
            expect(new URLSearchParams(endpoint.split('?')[1]).get('ref')).toBe(
              ref
            );
            return activity([
              {
                id: 1,
                ref,
                timestamp: at(20),
                activity_type: 'push',
                before,
                after: head,
                actor: { email: 'not-for-telemetry@example.invalid' },
              },
            ]);
          }
          if (endpoint === 'graphql')
            return {
              data: {
                search: {
                  issueCount: 1,
                  nodes: [pr],
                  pageInfo: { hasNextPage: false },
                },
              },
            };
          if (endpoint.includes('source-validation.yml'))
            return {
              total_count: 1,
              workflow_runs: [
                run(42, 'success', 18, 7, {
                  head_sha: head,
                  head_branch: pr.headRefName,
                  head_repository: { id: repo.databaseId },
                  repository: { id: repo.databaseId },
                }),
              ],
            };
          return { total_count: 0, workflow_runs: [] };
        },
      });
      expect(summary.sourcePushEvidence).toMatchObject({
        sampled: 1,
        matched: Number(matched),
        unknown: Number(!matched),
        receipts: matched
          ? [
              {
                pr: 7,
                activityId: 1,
                before,
                sourceSha: head,
                pushedAt: at(20),
                sourceValidationRunId: 42,
                firstAllRequiredGreenAt: null,
              },
            ]
          : [],
      });
      expect(summary.mainMergeThroughput.merged24h).toBe(1);
      expect(JSON.stringify(summary)).not.toContain('example.invalid');
      expect(JSON.stringify(summary)).not.toContain(ref);
    }
  );

  it('keeps complete run and merge receipts when optional job evidence fails', () => {
    const calls = [];
    const s = collect({
      repo: 'fixture/repo',
      now: NOW,
      gh([endpoint]) {
        calls.push(endpoint);
        if (endpoint.includes('/jobs?')) throw new Error('job read failed');
        if (endpoint === 'graphql')
          return {
            data: {
              search: {
                issueCount: 2,
                pageInfo: { hasNextPage: false },
                nodes: [
                  { number: 1, baseRefName: 'main', mergedAt: at(10) },
                  { number: 2, baseRefName: 'release', mergedAt: at(20) },
                ].map(row => ({ ...row, timelineItems: { nodes: [] } })),
              },
            },
          };
        return {
          total_count: 4,
          workflow_runs: [
            run(1, 'success', 15, 4, { run_attempt: 2 }),
            run(2, 'success', 20, 8),
            run(3, 'cancelled', 25),
            run(4, null, 30, 0, { status: 'in_progress' }),
          ],
        };
      },
    });
    expect(calls.filter(endpoint => endpoint.includes('/jobs?'))).toEqual([
      'repos/fixture/repo/actions/runs/1/attempts/2/jobs?per_page=100',
    ]);
    expect(s.collection).toMatchObject({
      jobsComplete: false,
      jobSampleError: 'request-failed',
      mergedPrsComplete: true,
    });
    expect(s.criticalPath).toEqual([]);
    expect(s.mergeGroupRunnerMinutesPerMerge).toBeNull();
    expect(s.mergeGroupCiSeconds).toMatchObject({ n: 2, p50: 240, p90: 480 });
    expect(s.groupOutcomes['24h']).toMatchObject({ success: 2, cancelled: 1 });
    expect(s.unfinishedGroupRuns).toBe(1);
    expect(s.mainMergeThroughput).toMatchObject({
      complete: true,
      merged1h: 1,
      merged24h: 1,
      hourly: { n: 24, p50: 0, p90: 0 },
      signal: 'below-floor',
    });
  });

  it('distinguishes a verified empty hour from missing and conflicting inventory', () => {
    const merge = (number, minutesAgo) => ({
      number,
      mergedAt: at(minutesAgo),
      baseRefName: 'main',
    });
    const rows = Array.from({ length: 8 }, (_, i) => merge(i + 1, i));
    const observe = (mergedPrs, distinctCount, mergedPrsComplete = true) =>
      summarize({
        now: NOW,
        mergedPrs,
        distinctMergedPrCount: distinctCount,
        collection: { mergedPrsComplete },
      }).mainMergeThroughput;
    expect(observe([merge(9, 60), merge(10, 1440)], 2)).toMatchObject({
      complete: true,
      merged1h: 0,
      merged24h: 1,
      signal: 'below-floor',
    });
    expect(observe([...rows, rows[0]], 8)).toMatchObject({
      merged1h: 8,
      signal: 'at-or-above-floor',
    });
    for (const unavailable of [
      observe(rows, 9),
      observe(rows, 8, false),
      observe([...rows, merge(1, 89)], 8),
    ])
      expect(unavailable).toMatchObject({
        complete: false,
        merged1h: null,
        merged24h: null,
        hourly: { n: 0, p50: null, p90: null },
        signal: 'missing-data',
      });
  });
});
