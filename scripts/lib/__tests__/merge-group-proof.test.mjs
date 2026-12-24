import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  advisoryQueueFailures,
  advisoryReportDecision,
  hasExactSuccessfulMergeGroupProof,
  MERGE_SUITE_SCOPE_FULL,
  MERGE_SUITE_SCOPE_ORDINARY,
  mergeSuiteScopeJobName,
  resolveMergeSuiteScope,
} from '../../../.github/scripts/merge-group-proof.mjs';
import { checkMainQueueProvenance } from '../../../.github/scripts/verify-main-release-readiness.mjs';

const SHA = 'c'.repeat(40);
const RUN_ID = 46237738967;

it('does not allocate a neutral provenance runner before combined-head gates', () => {
  const workflow = /** @type {{ jobs: Record<string, { if: string }> }} */ (
    load(readFileSync('.github/workflows/ci.yml', 'utf8'))
  );
  const needs = {
    'main-queue-provenance': { result: 'skipped', outputs: {} },
    'ci-path-changes': { result: 'success', outputs: { run_neon: 'true' } },
  };
  const evaluate = (id, event, cancelled = false) =>
    runInNewContext(
      workflow.jobs[id].if
        .replace(/^\s*\$\{\{\s*|\s*\}\}\s*$/g, '')
        .replace(/needs\.([a-z0-9-]+)/g, 'needs["$1"]'),
      {
        always: () => true,
        cancelled: () => cancelled,
        github: { event_name: event, ref: 'refs/heads/main' },
        needs,
      },
      { timeout: 1000 }
    );

  expect(evaluate('main-queue-provenance', 'merge_group')).toBe(false);
  expect(evaluate('main-queue-provenance', 'push')).toBe(true);
  expect(evaluate('main-queue-provenance', 'workflow_dispatch')).toBe(true);
  for (const id of [
    'ci-path-changes',
    'ci-risk-classifier',
    'ci-secret-scan',
  ]) {
    expect(workflow.jobs[id].if).toContain('always()');
    expect(evaluate(id, 'merge_group')).toBe(true);
    expect(evaluate(id, 'push')).toBe(false);
  }
  for (const id of ['ci-merge-group-admission', 'neon-db']) {
    expect(workflow.jobs[id].if).toContain('!cancelled()');
    expect(evaluate(id, 'merge_group')).toBe(true);
    expect(evaluate(id, 'merge_group', true)).toBe(false);
    needs['ci-path-changes'].result = 'failure';
    expect(evaluate(id, 'merge_group')).toBe(false);
    needs['ci-path-changes'].result = 'success';
  }
});

const job = (name, conclusion = 'success') => ({
  name,
  status: 'completed',
  conclusion,
});

// Merge-group run 46237738967 (bb57c3f2): PR Ready passed, so the queue
// merged it, but Storybook Surface Matrix failed, the run concluded failure,
// and main reran the whole suite. Lighthouse (dashboard gate) is post-merge
// on main (JOV-17045), not a merge-group job.
const queueJobs = (...extra) => [
  job('PR Ready'),
  job(mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL)),
  job('Unit Tests'),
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

  it('replays pending Storybook on queue 46834054276 without hiding required red', () => {
    const jobs = queueJobs().map(entry =>
      entry.name === 'Storybook Surface Matrix (combined) (1)'
        ? { ...entry, status: 'in_progress', conclusion: null }
        : entry
    );
    const input = {
      sha: SHA,
      runs: [{ ...run(), status: 'in_progress', conclusion: null }],
      jobsByRun: new Map([[RUN_ID, jobs]]),
    };
    expect(hasExactSuccessfulMergeGroupProof(input)).toBe(true);
    expect(advisoryQueueFailures(jobs)).toEqual([]);
    expect(advisoryReportDecision(jobs)).toBe('skip');
    jobs.push(job('Build + Layout (combined)', 'failure'));
    expect(hasExactSuccessfulMergeGroupProof(input)).toBe(false);
  });

  it('treats a historical Lighthouse dashboard failure as required, not advisory', () => {
    expect(
      proves(queueJobs(job('Lighthouse (dashboard gate)', 'failure')))
    ).toBe(false);
    expect(
      advisoryQueueFailures(
        queueJobs(job('Lighthouse (dashboard gate)', 'failure'))
      )
    ).toEqual(['Storybook Surface Matrix (combined) (1)']);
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
      advisoryFailures: ['Storybook Surface Matrix (combined) (1)'],
      advisoryReport: 'failure',
      currentMainSha: SHA,
      disposition: 'proven',
    });
  });
});

const claimStep = (
  conclusion = 'success',
  name = mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL)
) => ({
  name,
  status: 'completed',
  conclusion,
});

const readyWithClaim = (steps = [claimStep()]) => ({
  name: 'PR Ready',
  status: 'completed',
  conclusion: 'success',
  steps,
});

const fullMatrix = () => [
  ...Array.from({ length: 14 }, (_, index) =>
    job(`Unit Tests (${index + 1}/14)`)
  ),
  job('Unit Tests (packages/ui)'),
];

describe('suite claim recorded inside PR Ready', () => {
  it('accepts the claim step while an advisory job is still running', () => {
    const jobs = [
      readyWithClaim(),
      {
        ...job('Storybook Surface Matrix (combined) (1)'),
        status: 'in_progress',
        conclusion: null,
      },
    ];
    expect(proves(jobs)).toBe(true);
    expect(advisoryQueueFailures(jobs)).toEqual([]);
    expect(advisoryReportDecision(jobs)).toBe('skip');
  });

  it('falls back when the claim step is skipped, failed, missing, or unreadable', () => {
    expect(proves([readyWithClaim([claimStep('skipped')])])).toBe(false);
    expect(proves([readyWithClaim([claimStep('failure')])])).toBe(false);
    expect(proves([readyWithClaim([])])).toBe(false);
    expect(proves([{ ...readyWithClaim(), steps: null }])).toBe(false);
    expect(proves([{ ...readyWithClaim(), steps: 'unreadable' }])).toBe(false);
    expect(
      resolveMergeSuiteScope([
        { name: 'PR Ready', status: 'completed', conclusion: 'success' },
      ])
    ).toBeNull();
  });

  it('falls back on a partial matrix, cancelled units, or a failed job', () => {
    const matrix = fullMatrix();
    expect(proves([readyWithClaim(), ...matrix])).toBe(true);
    expect(proves([readyWithClaim(), ...matrix.slice(0, -1)])).toBe(false);
    expect(
      proves([readyWithClaim(), job('Unit Tests (1/14)', 'cancelled')])
    ).toBe(false);
    expect(proves([readyWithClaim(), job('ci-fast', 'failure')])).toBe(false);
  });

  it('falls back on the wrong commit', () => {
    expect(
      hasExactSuccessfulMergeGroupProof({
        sha: 'd'.repeat(40),
        runs: [run()],
        jobsByRun: new Map([[RUN_ID, [readyWithClaim()]]]),
      })
    ).toBe(false);
  });

  it('refuses two claims, a disagreeing claim, and a scope job that has not finished', () => {
    expect(
      resolveMergeSuiteScope([readyWithClaim([claimStep(), claimStep()])])
    ).toBeNull();
    expect(
      resolveMergeSuiteScope([
        readyWithClaim([
          claimStep(
            'success',
            mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_ORDINARY)
          ),
        ]),
        job(mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL)),
      ])
    ).toBeNull();
    const pending = {
      name: mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL),
      status: 'queued',
      conclusion: null,
    };
    expect(proves([readyWithClaim(), pending])).toBe(false);
  });
});
