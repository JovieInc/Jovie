import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  evaluateCrossFamilyLaneAdmission,
  mapGraphqlReviewThreads,
} from '../cross-family-lane-admission.mjs';
import { fixture, script, sha } from './helpers/green-enroll-fixture.mjs';

const ENROLL_YML = readFileSync(
  '.github/workflows/merge-queue-green-enroll.yml',
  'utf8'
);

/** GraphQL slice used by queryPr for cross-family Capy thread admission. */
const QUERY_PR_REVIEW_THREAD_COMMENTS =
  /reviewThreads\(first: 100\)\s*\{[\s\S]*?comments\(first: 1\)\s*\{[\s\S]*?nodes\s*\{([^}]+)\}/;

const agentPrSnapshot = {
  headRefName: 'cursor/capy-enqueue-hold-fc74',
  body: 'Builder-family: xai\nBuilder-model: grok-4.6\nBuilder-session: bc-48672e13-51b3-520a-b9cb-a0697171fc74\n',
  author: { login: 'cursor[bot]' },
};

const highRiskFiles = {
  changedFilesConnection: {
    nodes: [{ path: 'apps/web/lib/auth/session.ts' }],
    pageInfo: { hasNextPage: false },
  },
};

const capyFindingThread = (/** @type {boolean} */ withBody) => ({
  reviewThreads: {
    nodes: [
      {
        isResolved: false,
        isOutdated: false,
        comments: {
          nodes: [
            {
              ...(withBody
                ? {
                    body: '### Finding\n\n<!-- capy:finding:01MB6YXXXB231ZQFRQBDWQAJDX -->\n',
                  }
                : {}),
              author: { login: 'capy-ai[bot]' },
              originalCommit: { oid: sha },
            },
          ],
        },
      },
    ],
  },
});

test('queryPr selects comment body on review threads (fail closed without it)', () => {
  const match = ENROLL_YML.match(QUERY_PR_REVIEW_THREAD_COMMENTS);
  assert.ok(
    match,
    'expected reviewThreads comments selection in enroll workflow'
  );
  assert.match(
    match[1],
    /\bbody\b/,
    'comment body must be selected so mapGraphqlReviewThreads can match capy:finding markers'
  );
  assert.match(script, /\bbody\b/);
  assert.match(
    ENROLL_YML,
    /changedFilesConnection: files\(first: 100\)/,
    'queryPr must alias changed files so pr.files stays an array for lane admission'
  );
  assert.match(
    ENROLL_YML,
    /scripts\/lib\/capy-admission-policy\.mjs/,
    'enroll sparse-checkout must include capy-admission-policy.mjs'
  );
});

test('green enroll holds branch-green agent PRs without exact-head capy-ai review', async () => {
  const result = await fixture({
    overrides: {
      1: {
        ...agentPrSnapshot,
        reviewThreads: capyFindingThread(false).reviewThreads,
      },
    },
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(line =>
      /HELD #1@[a-f0-9]{40}: (no-valid-cross-family-review|cross-family-review-in-flight)/.test(
        line
      )
    ),
    result.notices.join('\n')
  );
});

test('green enroll holds agent PRs with unresolved Capy finding threads when body is present', async () => {
  const result = await fixture({
    overrides: {
      1: {
        ...agentPrSnapshot,
        ...highRiskFiles,
        ...capyFindingThread(true),
      },
    },
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(line =>
      /HELD #1@[a-f0-9]{40}: capy-unresolved-review-thread/.test(line)
    ),
    result.notices.join('\n')
  );
});

test('cross-family admission ignores Capy finding markers when GraphQL omits comment body', () => {
  const nodes = capyFindingThread(false).reviewThreads.nodes;
  const threads = mapGraphqlReviewThreads(nodes);
  const verdict = evaluateCrossFamilyLaneAdmission({
    pr: agentPrSnapshot,
    headSha: sha,
    comments: [],
    reviews: [],
    reviewThreads: threads,
  });
  assert.notEqual(verdict.reason, 'capy-unresolved-review-thread');
  assert.equal(threads[0]?.body, '');
});
