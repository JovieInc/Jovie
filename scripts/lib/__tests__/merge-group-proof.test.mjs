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
      if (url.includes(`/actions/runs/${RUN_ID}/jobs?`)) {
        const jobs = queueJobs();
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
      advisoryFailures: [
        'Lighthouse (dashboard gate)',
        'Storybook Surface Matrix (combined) (1)',
      ],
      currentMainSha: SHA,
      disposition: 'proven',
    });
  });
});
