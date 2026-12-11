import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { sha } from './green-enroll-fixture.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const workflow = load(
  readFileSync('.github/workflows/merge-queue-green-enroll.yml', 'utf8')
);
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

const dequeueScript = workflow.jobs['dequeue-held'].steps.find(
  step => step.with?.script
).with.script;
const runDequeue = new AsyncFunction(
  'github',
  'context',
  'core',
  dequeueScript
);
export const labelEvent = (label = 'hold') => ({
  pull_request: { number: 7, head: { sha } },
  label: { name: label },
});
/** @param {Record<string, unknown>} overrides */
export const heldPR = (overrides = {}) => ({
  id: 'PR_7',
  state: 'OPEN',
  headRefOid: sha,
  isInMergeQueue: true,
  labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 'hold' }] },
  ...overrides,
});

/**
 * @param {{ payload?: object, currentPR?: unknown, readError?: Error,
 * mutationError?: Error, beforeReadResponse?: () => Promise<void> }} options
 */
export async function dequeueFixture({
  payload = labelEvent(),
  currentPR = heldPR(),
  readError,
  mutationError,
  beforeReadResponse,
} = {}) {
  /** @type {Record<string, unknown>[]} */
  const reads = [];
  /** @type {Record<string, unknown>[]} */
  const mutations = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const notices = [];
  /** @type {{ issue_number: number, body: string }[]} */
  const comments = [];
  await runDequeue(
    {
      rest: {
        issues: {
          createComment: async (
            /** @type {{ issue_number: number, body: string }} */ args
          ) => {
            comments.push(args);
            return {};
          },
        },
      },
      graphql: async (
        /** @type {string} */ query,
        /** @type {Record<string, unknown>} */ variables
      ) => {
        if (query.includes('mutation(')) {
          assert.match(query, /dequeuePullRequest/);
          assert.doesNotMatch(
            query,
            /enqueuePullRequest|disablePullRequestAutoMerge/
          );
          mutations.push(variables);
          if (mutationError) throw mutationError;
          return { dequeuePullRequest: { clientMutationId: null } };
        }
        reads.push(variables);
        assert.deepEqual(variables, {
          owner: 'JovieInc',
          repo: 'Jovie',
          number: 7,
        });
        if (readError) throw readError;
        await beforeReadResponse?.();
        return { repository: { pullRequest: currentPR } };
      },
    },
    {
      repo: { owner: 'JovieInc', repo: 'Jovie' },
      payload: { sender: { login: 'some-agent' }, ...payload },
    },
    {
      info() {},
      notice: (/** @type {string} */ message) => notices.push(message),
      warning: (/** @type {string} */ message) => warnings.push(message),
    }
  );
  return { reads, mutations, warnings, notices, comments };
}
