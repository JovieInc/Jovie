// ci-lane: script-contract-node group=runner-rerun
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  collectEvidence,
  planUnacquiredRerun,
  RERUN_ATTEMPT_CAP,
} from '../../pr-unacquired-runner-rerun.mjs';

const sha = '41f2240f9ee5b3ee6116dbe0c8dc94ca9a231a8f';
const mainCi = {
  id: 37363542185,
  event: 'push',
  head_branch: 'main',
  head_sha: sha,
  path: '.github/workflows/ci.yml',
  run_attempt: 1,
  conclusion: 'failure',
};
const releaseJob = {
  id: 111945401339,
  name: 'Main Release Ready',
  conclusion: 'cancelled',
  runner_id: 0,
  runner_name: '',
  steps: [],
};
const acquisitionAnnotation = {
  message:
    'The job was not acquired by Runner of type hosted even after multiple attempts',
};

function replay({
  run = mainCi,
  jobs = [releaseJob],
  nextPage = [releaseJob],
  annotations = [acquisitionAnnotation],
  mainHead = sha,
} = {}) {
  const calls = [];
  const api = path => {
    calls.push(path);
    if (path.endsWith('&page=2')) return { jobs: nextPage };
    if (path.includes('/attempts/')) return { jobs };
    if (path.includes('/annotations')) return annotations;
    if (path.endsWith('/git/ref/heads/main'))
      return { object: { sha: mainHead } };
    throw new Error(`Unexpected API path ${path}`);
  };
  const evidence = collectEvidence(api, 'JovieInc/Jovie', run);
  return { plan: planUnacquiredRerun(evidence), calls };
}

test('the observed main CI failure targets only Main Release Ready for retry', () => {
  const { plan, calls } = replay();
  assert.equal(plan.rerun, true);
  assert.ok('job' in plan);
  assert.equal(plan.job, releaseJob.id);
  assert.equal(calls.length, 3);
});

test('main CI can find the release gate on a later page', () => {
  const { plan } = replay({
    jobs: Array.from({ length: 100 }, () => ({
      ...releaseJob,
      name: 'Other job',
    })),
  });
  assert.ok('job' in plan);
  assert.equal(plan.job, releaseJob.id);
});

test('main CI declines stale heads, other jobs, started jobs and unannotated cancellations', () => {
  for (const fixture of [
    { mainHead: 'b'.repeat(40) },
    { jobs: [{ ...releaseJob, name: 'Other job' }] },
    { jobs: [{ ...releaseJob, runner_id: 1 }] },
    { annotations: [] },
  ]) {
    assert.equal(replay(fixture).plan.rerun, false);
  }
});

test('other push workflows, branches and exhausted attempts stop before API reads', () => {
  for (const run of [
    { ...mainCi, path: '.github/workflows/other.yml' },
    { ...mainCi, head_branch: 'other' },
    { ...mainCi, run_attempt: RERUN_ATTEMPT_CAP + 1 },
  ]) {
    const { calls, plan } = replay({ run });
    assert.deepEqual(calls, []);
    assert.equal(plan.rerun, false);
  }
});
