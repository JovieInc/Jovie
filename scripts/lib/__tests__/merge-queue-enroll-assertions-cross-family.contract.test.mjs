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

const pinBumpState = {
  number: 30356,
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  headRefOid: HEAD,
  headRefName: 'compounding/ci-pin-539f6137',
  title: 'chore(ci): bump company guards pin to 539f6137',
  body: '',
  authorLogin: 'jovie-bot[bot]',
  labels: { nodes: [] },
};

test('native enroll assertions hold jovie-bot ci-pin PRs without exact-head Capy review', async () => {
  await assert.rejects(
    () =>
      assertEnrollCandidateForEnqueue(pinBumpState, HEAD, {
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

test('controller-repair env does not bypass cross-family gate for agent PRs', async () => {
  const prevDrain = process.env.DRAIN_PROMOTION_MODE;
  const prevSkip = process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE;
  process.env.DRAIN_PROMOTION_MODE = 'controller-repair-only';
  process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE =
    'controller-repair-only';
  try {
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
        assert.match(
          String(error.message ?? ''),
          /no-valid-cross-family-review/
        );
        return true;
      }
    );
  } finally {
    if (prevDrain === undefined) delete process.env.DRAIN_PROMOTION_MODE;
    else process.env.DRAIN_PROMOTION_MODE = prevDrain;
    if (prevSkip === undefined) {
      delete process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE;
    } else process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE = prevSkip;
  }
});
