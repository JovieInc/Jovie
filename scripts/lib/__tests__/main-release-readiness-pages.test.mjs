import { describe, expect, it } from 'vitest';
import {
  findExactQueueProof,
  MERGE_SUITE_SCOPE_FULL,
  mergeSuiteScopeJobName,
} from '../../../.github/scripts/verify-main-release-readiness.mjs';

const SHA = 'a'.repeat(40);
const RUN_ID = 41;
const JOBS_PATH = `/actions/runs/${RUN_ID}/jobs?`;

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

function proofFor(jobsForUrl) {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (url.includes('/actions/workflows/ci.yml/runs?')) {
      return jsonResponse({
        workflow_runs: [
          {
            id: RUN_ID,
            event: 'merge_group',
            head_sha: SHA,
            status: 'completed',
            conclusion: 'success',
          },
        ],
      });
    }
    if (url.includes(JOBS_PATH)) return jsonResponse(jobsForUrl(url));
    throw new Error(`Unexpected URL: ${url}`);
  };
  const result = findExactQueueProof({
    repository: 'JovieInc/Jovie',
    sha: SHA,
    token: 'token',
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

    await expect(result).resolves.toEqual({ proven: true, runId: RUN_ID });
    expect(calls).toHaveLength(3);
    expect(calls[1]).toContain(`${JOBS_PATH}filter=latest&per_page=100&page=1`);
    expect(calls[2]).toContain(`${JOBS_PATH}filter=latest&per_page=100&page=2`);
  });

  it('stops after one page when the list fits', async () => {
    const { calls, result } = proofFor(() => ({
      total_count: 1,
      jobs: [success('PR Ready')],
    }));

    await expect(result).resolves.toEqual({ proven: true, runId: RUN_ID });
    expect(calls).toHaveLength(2);
  });

  it('withholds proof when the jobs list ends short of its total', async () => {
    // PR Ready with the scope job unread would look like a legacy unscoped
    // run, which counts as full proof. A partial list must not.
    const { result } = proofFor(() => ({
      total_count: 103,
      jobs: [success('PR Ready')],
    }));

    await expect(result).resolves.toEqual({ proven: false, runId: null });
  });
});
