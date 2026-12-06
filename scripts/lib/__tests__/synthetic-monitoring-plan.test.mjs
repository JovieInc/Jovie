// ci-lane: script-contract-vitest
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  hasPreviousScheduledSyntheticPass,
  planSyntheticMonitoringAction,
  runSyntheticMonitoringIntake,
  writeScheduledSyntheticRecoveryProof,
} from '../../synthetic-monitoring-intake.mjs';
import {
  captureWarnings,
  ISSUE,
  installRetryFixture,
} from './linear-rate-limit-retry.fixtures.mjs';

const CURRENT_SHA = 'a'.repeat(40);
const PREVIOUS_SHA = 'b'.repeat(40);
const DEEP_TITLE = 'Production Synthetic Monitoring (17 */6 * * *)';
const REPOSITORY = 'JovieInc/Jovie';
const currentRun = {
  id: 101,
  head_sha: CURRENT_SHA,
  head_branch: 'main',
  event: 'schedule',
  display_title: DEEP_TITLE,
  run_attempt: 1,
  created_at: '2026-12-04T06:17:00Z',
};
const previousRun = {
  ...currentRun,
  id: 99,
  head_sha: PREVIOUS_SHA,
  created_at: '2026-12-04T00:17:00Z',
};
const recoveryEnv = {
  TEST_STATUS: 'passed',
  FLAKY_TESTS: '0',
  GITHUB_EVENT_NAME: 'schedule',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_RUN_ID: '101',
  GITHUB_SHA: CURRENT_SHA,
  GITHUB_REPOSITORY: REPOSITORY,
};

function evidenceReader({
  current = currentRun,
  previous = previousRun,
  previousJob = {},
  previousJobPage = {},
} = {}) {
  const earlierPositive = {
    ...previousRun,
    id: 94,
    created_at: '2026-12-03T18:17:00Z',
  };
  const dailyWrapper = {
    ...currentRun,
    id: 100,
    created_at: '2026-12-04T05:17:00Z',
    display_title: 'Production Synthetic Monitoring (47 7 * * *)',
    conclusion: 'success',
  };
  const catchup = {
    ...currentRun,
    id: 98,
    created_at: '2026-12-04T05:14:00Z',
    event: 'workflow_dispatch',
    conclusion: 'success',
  };
  const rest = vi.fn(async (method, path) => {
    expect(method).toBe('GET');
    if (path.endsWith('branch=main&event=schedule&per_page=10')) {
      return {
        status: 200,
        json: () => ({
          workflow_runs: [
            current,
            dailyWrapper,
            catchup,
            previous,
            earlierPositive,
          ],
        }),
      };
    }
    const [runId] =
      /[0-9]+(?=\/attempts\/1\/jobs\?per_page=100$)/.exec(path) ?? [];
    if (runId !== String(previous.id))
      throw new Error('Unexpected job-evidence request');
    const run = previous;
    return {
      status: 200,
      json: () => ({
        total_count: 1,
        jobs: [
          {
            id: run.id + 1000,
            name: 'Production Synthetic Tests',
            run_id: run.id,
            run_attempt: run.run_attempt,
            head_sha: run.head_sha,
            status: 'completed',
            conclusion: 'success',
            completed_at: '2026-12-04T06:21:00Z',
            ...previousJob,
          },
        ],
        ...previousJobPage,
      }),
    };
  });
  return { rest };
}

describe('hasPreviousScheduledSyntheticPass', () => {
  const evaluate = options =>
    hasPreviousScheduledSyntheticPass({
      github: evidenceReader(options),
      repository: REPOSITORY,
      runId: 101,
      sha: CURRENT_SHA,
    });

  it('binds this run to the immediately previous genuine deep job and exact attempt', async () => {
    const github = evidenceReader();
    await expect(
      hasPreviousScheduledSyntheticPass({
        github,
        repository: REPOSITORY,
        runId: 101,
        sha: CURRENT_SHA,
      })
    ).resolves.toBe(true);
    expect(github.rest.mock.calls.map(([, path]) => path)).toEqual([
      '/repos/JovieInc/Jovie/actions/workflows/synthetic-monitoring.yml/runs?branch=main&event=schedule&per_page=10',
      '/repos/JovieInc/Jovie/actions/runs/99/attempts/1/jobs?per_page=100',
    ]);
  });

  it.each([
    [
      'a red previous deep job hidden behind daily green',
      { previousJob: { conclusion: 'failure' } },
    ],
    ['a skipped previous deep job', { previousJob: { conclusion: 'skipped' } }],
    ['the wrong attempt in the prior job', { previousJob: { run_attempt: 2 } }],
    ['a previous rerun', { previous: { ...previousRun, run_attempt: 2 } }],
    [
      'a current manual catch-up',
      { current: { ...currentRun, event: 'workflow_dispatch' } },
    ],
    [
      'a current wrapper',
      {
        current: {
          ...currentRun,
          display_title: 'Production Synthetic Monitoring (47 7 * * *)',
        },
      },
    ],
    [
      'the wrong merge SHA in the current job',
      { current: { ...currentRun, head_sha: PREVIOUS_SHA } },
    ],
    ['another run as the prior job', { previousJob: { run_id: 94 } }],
    ['a truncated prior job page', { previousJobPage: { total_count: 2 } }],
    [
      'no previous completed-job proof',
      { previousJobPage: { total_count: 0, jobs: [] } },
    ],
    [
      'a non-evidence prior completion timestamp',
      { previousJob: { completed_at: null } },
    ],
  ])('keeps recovery unproved for %s', async (_name, options) => {
    await expect(evaluate(options)).resolves.toBe(false);
  });
});

describe('planSyntheticMonitoringAction', () => {
  it('treats a passed rerun and flake-only results as flakes', () => {
    expect(
      planSyntheticMonitoringAction({
        testStatus: 'passed',
        runAttempt: 2,
      })
    ).toMatchObject({ action: 'flake' });
    expect(
      planSyntheticMonitoringAction({
        testStatus: 'passed',
        flakyCount: 1,
      })
    ).toMatchObject({ action: 'flake', reason: 'flake' });
  });

  it('files on an exhausted in-job retry or a second red run', () => {
    expect(
      planSyntheticMonitoringAction({
        testStatus: 'failed',
        failedRetry: true,
      })
    ).toMatchObject({ action: 'upsert', reason: 'in_job_retry_failed' });
    expect(
      planSyntheticMonitoringAction({
        testStatus: 'failed',
        previousConclusion: 'failure',
      })
    ).toMatchObject({ action: 'upsert', reason: 'consecutive_red' });
  });

  it('does not resolve from the daily wrapper conclusion alone', () => {
    expect(
      planSyntheticMonitoringAction({
        testStatus: 'passed',
        previousConclusion: 'success',
        scheduledRecovery: false,
      })
    ).toEqual({ action: 'hold', reason: 'need_second_green' });
  });

  it('holds a single red and the first green, then resolves the second green', () => {
    expect(
      planSyntheticMonitoringAction({ testStatus: 'error' })
    ).toMatchObject({ action: 'hold', reason: 'need_second_red' });
    expect(
      planSyntheticMonitoringAction({
        testStatus: 'passed',
        previousConclusion: 'failure',
      })
    ).toMatchObject({ action: 'hold', reason: 'need_second_green' });
    expect(
      planSyntheticMonitoringAction({
        testStatus: 'passed',
        scheduledRecovery: true,
      })
    ).toMatchObject({ action: 'resolve', reason: 'second_green' });
  });
});

describe('runSyntheticMonitoringIntake', () => {
  const directory = installRetryFixture();

  it('keeps a passing catch-up out of the closure path even with a green wrapper', async () => {
    const fetchImpl = vi.fn();
    const result = await runSyntheticMonitoringIntake({
      env: {
        ...recoveryEnv,
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        SYNTHETIC_SCHEDULE_PROOF: '101:1:' + CURRENT_SHA,
        PREVIOUS_CONCLUSION: 'success',
      },
      fetchImpl,
    });
    expect(result).toMatchObject({
      action: 'hold',
      reason: 'need_second_green',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('emits no proof when prior evidence cannot be read and holds Linear open', async () => {
    const producerOutput = join(directory(), 'producer-output');
    const reporterOutput = join(directory(), 'reporter-output');
    const github = {
      rest: vi.fn(async () => ({ status: 503, json: () => ({}) })),
    };
    const { warnings } = await captureWarnings(() =>
      writeScheduledSyntheticRecoveryProof({
        env: { ...recoveryEnv, GITHUB_OUTPUT: producerOutput },
        github,
      })
    );
    expect(warnings.join('\n')).toContain('GitHub job evidence is unavailable');
    expect(existsSync(producerOutput)).toBe(false);
    const fetchImpl = vi.fn();
    const result = await runSyntheticMonitoringIntake({
      env: { ...recoveryEnv, GITHUB_OUTPUT: reporterOutput },
      fetchImpl,
    });
    expect(result).toMatchObject({
      action: 'hold',
      reason: 'need_second_green',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(readFileSync(reporterOutput, 'utf8')).toBe(
      'recovery_qualified=false\n'
    );
  });

  it('rejects a producer receipt carrying another run identity', async () => {
    const fetchImpl = vi.fn();
    const result = await runSyntheticMonitoringIntake({
      env: { ...recoveryEnv, SYNTHETIC_SCHEDULE_PROOF: '99:1:' + CURRENT_SHA },
      fetchImpl,
    });
    expect(result).toMatchObject({
      action: 'hold',
      reason: 'need_second_green',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('incomplete recovery evidence leaves Linear open without failing the canary', async () => {
    const output = join(directory(), 'outputs');
    const producerOutput = join(directory(), 'producer');
    await writeScheduledSyntheticRecoveryProof({
      env: { ...recoveryEnv, GITHUB_OUTPUT: producerOutput },
      github: evidenceReader(),
    });
    const proof = readFileSync(producerOutput, 'utf8').trim().split('=')[1];
    expect(proof).toBe('101:1:' + CURRENT_SHA);

    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            team: {
              states: { nodes: [{ id: 'done', type: 'completed' }] },
              labels: ISSUE.labels,
            },
            issues: { nodes: [ISSUE] },
          },
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          data: {
            issue: {
              comments: {
                nodes: [],
                pageInfo: { hasNextPage: true, endCursor: null },
              },
            },
          },
        })
      );

    const { result, warnings } = await captureWarnings(() =>
      runSyntheticMonitoringIntake({
        env: {
          ...recoveryEnv,
          SYNTHETIC_SCHEDULE_PROOF: proof,
          GITHUB_OUTPUT: output,
        },
        fetchImpl,
      })
    );

    expect(result).toEqual({
      ok: true,
      action: 'defer',
      reason: 'linear_comments_incomplete',
    });
    expect(warnings.join('\n')).toContain('Synthetic recovery deferred');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(readFileSync(output, 'utf8')).toBe('recovery_qualified=true\n');
  });
});
