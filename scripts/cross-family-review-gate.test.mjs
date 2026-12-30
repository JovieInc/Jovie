import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePrContextFromEvent } from './cross-family-review-gate.mjs';
import {
  CROSS_FAMILY_REVIEWER_LOGINS,
  evaluateCrossFamilyReviewGate,
  formatCrossFamilyAttestation,
  normalizeReviewerLogin,
} from './lib/cross-family-review.mjs';

const HEAD = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);
const WRITER = 'cursor';
const REVIEWER = 'google';

const agentPr = {
  headRefName: 'cursor/cross-family-review-gate-b140',
  body: 'Builder-model: composer-2.5\nBuilder-family: cursor\n',
  authorLogin: 'cursor[bot]',
  number: 30268,
};

function attestationComment({
  headSha = HEAD,
  writerFamily = WRITER,
  reviewerFamily = REVIEWER,
  authorLogin = 'gemini-code-assist[bot]',
  reviewedAt = '2026-12-30T02:00:00.000Z',
} = {}) {
  return {
    body: formatCrossFamilyAttestation({
      headSha,
      writerFamily,
      reviewerFamily,
      reviewerModel: 'gemini-3-pro',
      prNumber: 30268,
      reviewedAt,
    }),
    authorLogin,
    createdAt: reviewedAt,
  };
}

test('no review fails (#30268)', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: 'Builder-family: cursor\n',
    commentBodies: [],
    reviews: [],
  });
  assert.equal(result.ok, false);
  assert.equal(result.mode, 'missing-attestation');
});

test('REQUEST_CHANGES without later approval fails (#30266)', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: 'Builder-family: cursor\n',
    commentBodies: [
      attestationComment({
        reviewedAt: '2026-12-30T01:00:00.000Z',
      }),
    ],
    reviews: [
      {
        state: 'CHANGES_REQUESTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T02:48:00.000Z',
        user: { login: 'gemini-code-assist[bot]' },
        body: 'blocker',
      },
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.mode, 'changes-requested');
});

test('same-family attestation fails', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: 'Builder-family: cursor\n',
    commentBodies: [attestationComment({ reviewerFamily: 'cursor' })],
    reviews: [],
  });
  assert.equal(result.ok, false);
});

test('stale SHA fails', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD2,
    commitMessage: 'Builder-family: cursor\n',
    commentBodies: [attestationComment({ headSha: HEAD })],
    reviews: [],
  });
  assert.equal(result.ok, false);
  assert.equal(result.mode, 'missing-attestation');
});

test('body-only or non-allowlisted login fails', () => {
  const bodyOnly = formatCrossFamilyAttestation({
    headSha: HEAD,
    writerFamily: WRITER,
    reviewerFamily: REVIEWER,
    prNumber: 30268,
  });
  const prBodyOnly = evaluateCrossFamilyReviewGate({
    pr: { ...agentPr, body: `${agentPr.body}\n${bodyOnly}` },
    headSha: HEAD,
    commitMessage: 'Builder-family: cursor\n',
    commentBodies: [],
    reviews: [],
  });
  assert.equal(prBodyOnly.ok, false);

  const wrongLogin = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: 'Builder-family: cursor\n',
    commentBodies: [attestationComment({ authorLogin: 'random-contributor' })],
    reviews: [],
  });
  assert.equal(wrongLogin.ok, false);
});

test('valid cross-family approval on exact SHA passes', () => {
  const reviewedAt = '2026-12-30T03:00:00.000Z';
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: 'Builder-family: cursor\n',
    commentBodies: [attestationComment({ reviewedAt })],
    reviews: [
      {
        state: 'CHANGES_REQUESTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T02:48:00.000Z',
        user: { login: 'gemini-code-assist[bot]' },
      },
      {
        state: 'APPROVED',
        commit_id: HEAD,
        submitted_at: reviewedAt,
        user: { login: 'gemini-code-assist[bot]' },
        body: attestationComment({ reviewedAt }).body,
      },
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'approved');
});

test('merge_group resolves PR from queue branch and verifies head sha', async () => {
  const headSha = HEAD;
  const prNumber = 99;
  const event = {
    merge_group: {
      head_sha: headSha,
      head_ref: `gh-readonly-queue/main/pr-${prNumber}-${headSha}`,
    },
  };
  const fakeGh = async args => {
    if (args[1]?.includes(`/pulls/${prNumber}`)) {
      return {
        code: 0,
        stdout: JSON.stringify({
          number: prNumber,
          body: 'Builder-family: cursor\n',
          head: { ref: 'cursor/foo-b140', sha: headSha },
          user: { login: 'cursor[bot]' },
        }),
        stderr: '',
        deferred: false,
      };
    }
    return { code: 1, stdout: '', stderr: 'unexpected', deferred: false };
  };
  const ctx = await resolvePrContextFromEvent(event, {
    gh: fakeGh,
    repository: 'JovieInc/Jovie',
  });
  assert.equal(ctx?.prNumber, prNumber);
  assert.equal(ctx?.headSha, headSha);
});

test('allowlist includes gemini-code-assist', () => {
  assert.ok(
    CROSS_FAMILY_REVIEWER_LOGINS.includes(
      normalizeReviewerLogin('gemini-code-assist[bot]')
    )
  );
});
