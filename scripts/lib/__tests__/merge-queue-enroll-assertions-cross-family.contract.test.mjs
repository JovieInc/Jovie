import assert from 'node:assert/strict';
import test from 'node:test';
import { assertEnrollCandidateForEnqueue } from '../merge-queue-enroll-assertions.mjs';

const HEAD = 'a'.repeat(40);

const agentState = {
  number: 30333,
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  headRefOid: HEAD,
  headRefName: 'cursor/capy-enqueue-hold-fc74',
  body: 'Builder-family: cursor\nBuilder-session: bc-48672e13-51b3-520a-b9cb-a0697171fc74\n',
  authorLogin: 'cursor[bot]',
  labels: { nodes: [] },
};

const deps = {
  runner: async () => {
    throw new Error('unexpected gh during cross-family skip');
  },
  repository: 'JovieInc/Jovie',
  backendError: (code, message, details) =>
    Object.assign(new Error(message), { code, details }),
  hardHoldLabels: () => [],
  runGhJson: async () => {
    throw new Error('unexpected gh json');
  },
  parseRepositorySlug: repository => {
    const [owner, name] = repository.split('/');
    return { owner, name };
  },
  graphqlArgs: () => [],
};

test('native enroll assertions hold agent PRs without exact-head Capy review', async () => {
  await assert.rejects(
    () =>
      assertEnrollCandidateForEnqueue(agentState, HEAD, {
        ...deps,
        runGhJson: async () => [],
      }),
    err => {
      /** @type {{ code?: string; message?: string }} */
      const error = err;
      assert.equal(error.code, 'cross_family_hold');
      assert.match(String(error.message ?? ''), /no-valid-cross-family-review/);
      return true;
    }
  );
});

test('controller-repair promotion mode skips cross-family Capy lane', async () => {
  const admission = await assertEnrollCandidateForEnqueue(
    agentState,
    HEAD,
    deps,
    { skipCrossFamilyLane: true }
  );
  assert.equal(admission.reason, 'cross-family-lane-skipped');
});
