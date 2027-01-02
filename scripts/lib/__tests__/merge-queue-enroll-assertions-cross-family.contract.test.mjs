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

for (const conflicts of [false, true]) {
  test(`native backend ${conflicts ? 'holds conflicting' : 'admits clean'} named review evidence`, async () => {
    const user = { login: 'capy-ai[bot]' };
    const calls = [];
    const run = () =>
      assertEnrollCandidateForEnqueue(agentState, HEAD, {
        ...deps,
        runGhJson: async (_runner, args) => {
          const endpoint = args[1] ?? '';
          calls.push(endpoint);
          if (endpoint.endsWith('/reviews'))
            return [
              [
                {
                  user,
                  state: 'COMMENTED',
                  commit_id: HEAD,
                  submitted_at: '2027-01-01T00:00:00Z',
                  body: 'Capy found no issues.\nReviewer-model: anthropic/claude-opus-5-6',
                },
              ],
            ];
          if (endpoint.includes('/pulls/') && endpoint.includes('/comments?'))
            return conflicts
              ? [
                  {
                    user,
                    original_commit_id: HEAD,
                    body: 'Reviewer-model: cursor/composer',
                  },
                ]
              : [];
          return [];
        },
      });
    if (conflicts) await assert.rejects(run, /same-family/);
    else assert.equal((await run()).allowed, true);
    assert.ok(
      calls.some(endpoint => endpoint.endsWith('/comments?per_page=100&page=1'))
    );
  });
}
