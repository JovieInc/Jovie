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
const WRITER_AGENT_ID = 'bc-a65f89a0-a996-5462-b259-0afc9211b140';
const REVIEWER_AGENT_ID = 'bc-b1111111-a111-4111-8111-111111111111';

const agentPr = {
  headRefName: 'cursor/cross-family-review-gate-b140',
  body: `Builder-model: composer-2.5\nBuilder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
  authorLogin: 'cursor[bot]',
  number: 30268,
};

function attestationComment({
  headSha = HEAD,
  writerFamily = WRITER,
  reviewerFamily = REVIEWER,
  authorLogin = 'gemini-code-assist[bot]',
  reviewedAt = '2026-12-30T02:00:00.000Z',
  writerAgentId = WRITER_AGENT_ID,
  reviewerAgentId = REVIEWER_AGENT_ID,
  reviewerModel = 'gemini-3-pro',
} = {}) {
  return {
    body: formatCrossFamilyAttestation({
      headSha,
      writerFamily,
      reviewerFamily,
      writerAgentId,
      reviewerAgentId,
      reviewerModel,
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
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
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
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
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
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [
      attestationComment({
        reviewerFamily: 'cursor',
        reviewerModel: 'composer-2.5',
      }),
    ],
    reviews: [],
  });
  assert.equal(result.ok, false);
});

test('stale SHA fails', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD2,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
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
    writerAgentId: WRITER_AGENT_ID,
    reviewerAgentId: REVIEWER_AGENT_ID,
    prNumber: 30268,
  });
  const prBodyOnly = evaluateCrossFamilyReviewGate({
    pr: { ...agentPr, body: `${agentPr.body}\n${bodyOnly}` },
    headSha: HEAD,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [],
    reviews: [],
  });
  assert.equal(prBodyOnly.ok, false);

  const wrongLogin = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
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
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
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

test('self-attestation from the same agent id fails', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [attestationComment({ reviewerAgentId: WRITER_AGENT_ID })],
    reviews: [],
  });
  assert.equal(result.ok, false);
  assert.equal(result.mode, 'missing-attestation');
});

test('shared-identity attestation with unverifiable family fails', () => {
  const lied = formatCrossFamilyAttestation({
    headSha: HEAD,
    writerFamily: WRITER,
    reviewerFamily: 'google',
    writerAgentId: WRITER_AGENT_ID,
    reviewerAgentId: REVIEWER_AGENT_ID,
    prNumber: 30268,
  });
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [
      {
        body: lied,
        authorLogin: 'cursor[bot]',
        createdAt: '2026-12-30T03:00:00Z',
      },
    ],
    reviews: [],
    allowReviewerLogins: [...CROSS_FAMILY_REVIEWER_LOGINS, 'cursor'],
  });
  assert.equal(result.ok, false);
});

test('native APPROVE from trusted cross-family login passes without JSON attestation', () => {
  const reviewedAt = '2026-12-30T04:00:00.000Z';
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [],
    reviews: [
      {
        state: 'APPROVED',
        commit_id: HEAD,
        submitted_at: reviewedAt,
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: 'LGTM — cross-family review via Codex.',
      },
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.reason, 'cross-family-native-review');
  assert.equal(result.approval?.validation?.reviewerFamily, 'openai');
});

test('native APPROVE on stale head fails', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD2,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [],
    reviews: [
      {
        state: 'APPROVED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T04:00:00.000Z',
        user: { login: 'chatgpt-codex-connector[bot]' },
      },
    ],
  });
  assert.equal(result.ok, false);
});

test('native APPROVE from same model family fails', () => {
  const openAiWriter = {
    ...agentPr,
    body: `Builder-model: gpt-5\nBuilder-family: openai\nBuilder-session: ${WRITER_AGENT_ID}\n`,
  };
  const result = evaluateCrossFamilyReviewGate({
    pr: openAiWriter,
    headSha: HEAD,
    commitMessage: `Builder-family: openai\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [],
    reviews: [
      {
        state: 'APPROVED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T04:00:00.000Z',
        user: { login: 'chatgpt-codex-connector[bot]' },
      },
    ],
  });
  assert.equal(result.ok, false);
});

test('native APPROVE from shared cursor login fails', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [],
    reviews: [
      {
        state: 'APPROVED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T04:00:00.000Z',
        user: { login: 'cursor[bot]' },
      },
    ],
    allowReviewerLogins: [...CROSS_FAMILY_REVIEWER_LOGINS, 'cursor'],
  });
  assert.equal(result.ok, false);
});

test('verified cross-family attestation with trusted model passes', () => {
  const result = evaluateCrossFamilyReviewGate({
    pr: agentPr,
    headSha: HEAD,
    commitMessage: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
    commentBodies: [
      attestationComment({
        reviewerFamily: 'google',
        reviewerModel: 'gemini-3-pro-preview',
      }),
    ],
    reviews: [],
  });
  assert.equal(result.ok, true);
  assert.equal(result.approval?.validation?.reviewerFamily, 'google');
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
          body: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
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

test('allowlist includes gemini-code-assist and excludes cursor', () => {
  assert.ok(
    CROSS_FAMILY_REVIEWER_LOGINS.includes(
      normalizeReviewerLogin('gemini-code-assist[bot]')
    )
  );
  assert.ok(
    !CROSS_FAMILY_REVIEWER_LOGINS.includes(
      normalizeReviewerLogin('cursor[bot]')
    )
  );
});
