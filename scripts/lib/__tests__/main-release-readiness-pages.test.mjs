import { describe, expect, it } from 'vitest';
import {
  findExactQueueProof,
  MERGE_SUITE_SCOPE_FULL,
  mergeSuiteScopeJobName,
  SCOPE_CLAIM_POLL_MS,
  SCOPE_CLAIM_WAIT_MS,
} from '../../../.github/scripts/verify-main-release-readiness.mjs';

const SHA = 'a'.repeat(40);
const RUN_ID = 41;
const RUN_PATH = `/actions/runs/${RUN_ID}`;
const JOBS_PATH = `${RUN_PATH}/attempts/1/jobs?`;
const RUN = {
  id: RUN_ID,
  event: 'merge_group',
  head_sha: SHA,
  head_branch: 'gh-readonly-queue/main/pr-1-example',
  run_attempt: 1,
  status: 'completed',
  conclusion: 'success',
};
const fullScope = () => success(mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL));

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
    async json() {
      return body;
    },
  };
}

function success(name) {
  return { name, status: 'completed', conclusion: 'success' };
}

function proofFor(
  jobsForUrl,
  { latest = RUN, budgetMs = 0, sleep = async () => {} } = {}
) {
  let reads = 0;
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (url.includes('/actions/workflows/ci.yml/runs?')) {
      return jsonResponse({
        workflow_runs: [RUN],
      });
    }
    if (url.endsWith(RUN_PATH)) return jsonResponse(latest);
    if (url.includes(JOBS_PATH)) {
      const { jobs, total_count } = jobsForUrl(url, ++reads);
      return jsonResponse({
        total_count,
        jobs: jobs.map((job, index) => ({
          id: (url.endsWith('&page=2') ? 100 : 0) + index + 1,
          run_id: RUN_ID,
          run_attempt: 1,
          head_sha: SHA,
          ...job,
        })),
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };
  const result = findExactQueueProof({
    repository: 'JovieInc/Jovie',
    sha: SHA,
    token: 'token',
    budgetMs,
    sleep,
    apiUrl: 'https://api.github.test',
    fetchImpl: /** @type {any} */ (fetchImpl),
  });
  return { calls, result };
}

describe('findExactQueueProof jobs pagination', () => {
  it('reads every jobs page when merge-group CI lists over 100 jobs', async () => {
    // Merge-group run 46227266471 listed 103 jobs with PR Ready and the scope
    // job on page 2, so one page sent every main push to the full fallback.
    const filler = Array.from({ length: 100 }, (_, index) =>
      success(`Lane ${index}`)
    );
    const { calls, result } = proofFor(url =>
      url.endsWith('&page=1')
        ? { total_count: 103, jobs: filler }
        : {
            total_count: 103,
            jobs: [
              success('Lane 100'),
              success('PR Ready'),
              success(mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL)),
            ],
          }
    );

    await expect(result).resolves.toEqual({
      proven: true,
      runId: RUN_ID,
      runAttempt: 1,
    });
    expect(calls).toHaveLength(4);
    expect(calls[1]).toContain(`${JOBS_PATH}per_page=100&page=1`);
    expect(calls[2]).toContain(`${JOBS_PATH}per_page=100&page=2`);
  });

  it('stops after one page when the list fits', async () => {
    const { calls, result } = proofFor(() => ({
      total_count: 2,
      jobs: [success('PR Ready'), fullScope()],
    }));

    await expect(result).resolves.toEqual({
      proven: true,
      runId: RUN_ID,
      runAttempt: 1,
    });
    expect(calls).toHaveLength(3);
  });

  it('withholds proof when the jobs list ends short of its total', async () => {
    const { result } = proofFor(() => ({
      total_count: 103,
      jobs: [success('PR Ready')],
    }));

    await expect(result).resolves.toEqual({
      proven: false,
      runId: null,
      runAttempt: null,
    });
  });

  it('reconciles a scope job whose status has not caught up once', async () => {
    const waits = [];
    const { result } = proofFor(
      (_, read) => ({
        total_count: 2,
        jobs: [
          success('PR Ready'),
          {
            ...fullScope(),
            status: read === 1 ? 'in_progress' : 'completed',
          },
        ],
      }),
      {
        budgetMs: 10_000,
        sleep: async ms => {
          waits.push(ms);
        },
      }
    );
    await expect(result).resolves.toMatchObject({
      proven: true,
      runAttempt: 1,
    });
    expect(waits).toEqual([2000]);
  });

  describe('while the suite-scope claim still waits for a runner', () => {
    // Queue run 51248743518 passed PR Ready at 04:59:09 and merged 618814a0.
    // Its claim got a runner at 05:03:32. Main read the run at 05:02:01, found
    // no claim, and re-ran every lane until 05:29:49.
    const ACTIVE_RUN = { ...RUN, status: 'in_progress', conclusion: null };
    const queuedClaim = () => ({
      ...fullScope(),
      status: 'queued',
      conclusion: null,
    });

    function replay(jobsAt, run = ACTIVE_RUN) {
      let clock = 0;
      const waits = [];
      const result = findExactQueueProof({
        repository: 'JovieInc/Jovie',
        sha: SHA,
        token: 'token',
        apiUrl: 'https://api.github.test',
        now: () => clock,
        sleep: async ms => {
          clock += ms;
          waits.push(ms);
        },
        fetchImpl: /** @type {any} */ (
          async url => {
            if (url.includes('/actions/workflows/ci.yml/runs?'))
              return jsonResponse({ workflow_runs: [run] });
            if (url.endsWith(RUN_PATH)) return jsonResponse(run);
            const jobs = jobsAt(clock).map((job, index) => ({
              id: index + 1,
              run_id: RUN_ID,
              run_attempt: 1,
              head_sha: SHA,
              ...job,
            }));
            return jsonResponse({ jobs, total_count: jobs.length });
          }
        ),
      });
      return { result, waits };
    }

    it('waits for the claim and reuses the queue proof', async () => {
      const claimedAt = 91_000;
      const { result, waits } = replay(clock => [
        success('PR Ready'),
        clock < claimedAt ? queuedClaim() : fullScope(),
      ]);
      await expect(result).resolves.toMatchObject({
        proven: true,
        runId: RUN_ID,
      });
      expect(waits).toEqual([2000, ...Array(5).fill(SCOPE_CLAIM_POLL_MS)]);
    });

    it('waits when GitHub has not listed the claim yet', async () => {
      const { result } = replay(clock =>
        clock < 30_000
          ? [success('PR Ready')]
          : [success('PR Ready'), fullScope()]
      );
      await expect(result).resolves.toMatchObject({ proven: true });
    });

    it('falls back when the claim never gets a runner', async () => {
      const { result, waits } = replay(() => [
        success('PR Ready'),
        queuedClaim(),
      ]);
      await expect(result).resolves.toMatchObject({ proven: false });
      const polls = Math.floor(
        (SCOPE_CLAIM_WAIT_MS - 2000) / SCOPE_CLAIM_POLL_MS
      );
      expect(waits).toEqual([2000, ...Array(polls).fill(SCOPE_CLAIM_POLL_MS)]);
    });

    it('falls back as soon as the claim or another required job fails', async () => {
      const failed = name => ({ ...success(name), conclusion: 'failure' });
      for (const settled of [
        [failed(mergeSuiteScopeJobName(MERGE_SUITE_SCOPE_FULL))],
        [queuedClaim(), failed('ci-fast')],
      ]) {
        const { result, waits } = replay(clock => [
          success('PR Ready'),
          ...(clock < 30_000 ? [queuedClaim()] : settled),
        ]);
        await expect(result).resolves.toMatchObject({ proven: false });
        expect(waits).toEqual([2000, SCOPE_CLAIM_POLL_MS, SCOPE_CLAIM_POLL_MS]);
      }
    });

    it('does not wait on a finished run or a failed PR Ready', async () => {
      const finished = replay(() => [success('PR Ready')], RUN);
      await expect(finished.result).resolves.toMatchObject({ proven: false });
      expect(finished.waits).toEqual([2000]);

      const red = replay(() => [
        { ...success('PR Ready'), conclusion: 'failure' },
        queuedClaim(),
      ]);
      await expect(red.result).resolves.toMatchObject({ proven: false });
      expect(red.waits).toEqual([2000]);
    });
  });

  it('withholds proof when a rerun starts after the job list was read', async () => {
    const { result } = proofFor(
      () => ({
        total_count: 2,
        jobs: [success('PR Ready'), fullScope()],
      }),
      { latest: { ...RUN, run_attempt: 2 } }
    );
    await expect(result).resolves.toMatchObject({ proven: false });
  });

  it('withholds proof when jobs from another attempt appear', async () => {
    const { result } = proofFor(() => ({
      total_count: 2,
      jobs: [success('PR Ready'), { ...fullScope(), run_attempt: 2 }],
    }));
    await expect(result).resolves.toMatchObject({ proven: false });
  });
});
