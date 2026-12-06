// ci-lane: script-contract-vitest group=main-release-readiness-pages
import { describe, expect, it } from 'vitest';
import {
  advisoryQueueFailures,
  hasExactSuccessfulMergeGroupProof,
  MERGE_SUITE_SCOPE_FULL,
  mergeSuiteScopeJobName,
} from '../../../.github/scripts/merge-group-proof.mjs';
import { checkMainQueueProvenance } from '../../../.github/scripts/verify-main-release-readiness.mjs';

const SHA = 'c'.repeat(40);
const RUN_ID = 46237738967;

const job = (name, conclusion = 'success') => ({
  name,
  status: 'completed',
  conclusion,
});

// Merge-group run 46237738967 (bb57c3f2): PR Ready passed, so the queue
// merged it, but Lighthouse (dashboard gate) and Storybook Surface Matrix
// failed, the run concluded failure, and main reran the whole suite.
const queueJobs = (...extra) => [
  job('PR Ready'),
  job(mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL)),
  job('Unit Tests'),
  job('Lighthouse (dashboard gate)', 'failure'),
  job('Storybook Surface Matrix (combined) (1)', 'failure'),
  ...extra,
];

const run = (conclusion = 'failure') => ({
  id: RUN_ID,
  event: 'merge_group',
  head_sha: SHA,
  head_branch: 'gh-readonly-queue/main/pr-1-example',
  run_attempt: 1,
  status: 'completed',
  conclusion,
});

const proves = (jobs, conclusion) =>
  hasExactSuccessfulMergeGroupProof({
    sha: SHA,
    runs: [run(conclusion)],
    jobsByRun: new Map([[RUN_ID, jobs]]),
  });

describe('merge-group proof with advisory jobs', () => {
  it('accepts an exact queue run whose only red jobs are advisory', () => {
    expect(proves(queueJobs())).toBe(true);
    expect(advisoryQueueFailures(queueJobs())).toEqual([
      'Lighthouse (dashboard gate)',
      'Storybook Surface Matrix (combined) (1)',
    ]);
  });

  it('replays queue 46921581052 with stale housekeeping status', () => {
    expect(
      proves(
        queueJobs({
          ...job('Merge Group Supersede Older Runs'),
          status: 'in_progress',
        }),
        'success'
      )
    ).toBe(true);
  });

  it('replays pending Lighthouse on queue 46834054276 without hiding required red', () => {
    const jobs = queueJobs().map(entry =>
      entry.name === 'Lighthouse (dashboard gate)'
        ? { ...entry, status: 'in_progress', conclusion: null }
        : entry
    );
    const input = {
      sha: SHA,
      runs: [{ ...run(), status: 'in_progress', conclusion: null }],
      jobsByRun: new Map([[RUN_ID, jobs]]),
    };
    expect(hasExactSuccessfulMergeGroupProof(input)).toBe(true);
    expect(advisoryQueueFailures(jobs)).toContain(
      'Lighthouse (dashboard gate)'
    );
    jobs.push(job('Build + Layout (combined)', 'failure'));
    expect(hasExactSuccessfulMergeGroupProof(input)).toBe(false);
  });

  it('rejects a missing matrix shard and a non-main queue ref', () => {
    const matrix = Array.from({ length: 14 }, (_, index) =>
      job(`Unit Tests (${index + 1}/14)`)
    );
    const jobs = queueJobs(...matrix, job('Unit Tests (packages/ui)'));
    expect(proves(jobs)).toBe(true);
    expect(proves(jobs.slice(0, -1))).toBe(false);
    expect(
      hasExactSuccessfulMergeGroupProof({
        sha: SHA,
        runs: [
          { ...run(), head_branch: 'gh-readonly-queue/staging/pr-1-example' },
        ],
        jobsByRun: new Map([[RUN_ID, jobs]]),
      })
    ).toBe(false);
  });

  it('rejects the run when any other job failed', () => {
    expect(proves(queueJobs(job('ci-fast', 'failure')))).toBe(false);
    expect(proves(queueJobs(job('Product Lane Receipt', 'cancelled')))).toBe(
      false
    );
  });

  it('rejects a cancelled run and a failed PR Ready', () => {
    expect(proves(queueJobs(), 'cancelled')).toBe(false);
    const prReadyRed = queueJobs().map(entry =>
      entry.name === 'PR Ready' ? job('PR Ready', 'failure') : entry
    );
    expect(proves(prReadyRed)).toBe(false);
  });

  it('hands main the advisory failures of the proving run', async () => {
    const fetchImpl = async url => {
      if (url.includes('/actions/workflows/ci.yml/runs?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ workflow_runs: [run()] }),
        };
      }
      if (url.endsWith(`/actions/runs/${RUN_ID}`)) {
        return { ok: true, json: async () => run() };
      }
      if (url.includes(`/actions/runs/${RUN_ID}/attempts/1/jobs?`)) {
        const jobs = queueJobs().map((entry, index) => ({
          ...entry,
          id: index + 1,
          run_id: RUN_ID,
          run_attempt: 1,
          head_sha: SHA,
        }));
        return {
          ok: true,
          status: 200,
          json: async () => ({ jobs, total_count: jobs.length }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };
    await expect(
      checkMainQueueProvenance({
        repository: 'JovieInc/Jovie',
        sha: SHA,
        token: 'token',
        apiUrl: 'https://api.github.test',
        fetchImpl: /** @type {any} */ (fetchImpl),
        resolveMain: async () => SHA,
      })
    ).resolves.toEqual({
      isCurrent: true,
      queueProven: true,
      proofRunId: RUN_ID,
      proofRunAttempt: 1,
      advisoryFailures: [
        'Lighthouse (dashboard gate)',
        'Storybook Surface Matrix (combined) (1)',
      ],
      currentMainSha: SHA,
      disposition: 'proven',
    });
  });
});
