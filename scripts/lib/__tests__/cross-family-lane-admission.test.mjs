import assert from 'node:assert/strict';
import test from 'node:test';
import { CAPY_REVIEW_SKIP_NOTE } from '../capy-review-gate.mjs';
import {
  capyReviewHasFindings,
  capyReviewHasNoFindings,
  crossFamilyReviewInFlight,
  evaluateCrossFamilyLaneAdmission,
  requiresExactHeadCapyReview,
} from '../cross-family-lane-admission.mjs';
import {
  formatCrossFamilyAttestation,
  isValidBuilderSessionId,
  resolveWriterAgentId,
} from '../cross-family-review.mjs';

const HEAD = 'ac15d1860d52c019c9452fe38bc8e09eb4f5f5b9';
const OLD_HEAD = 'b'.repeat(40);
const agentPr = {
  headRefName: 'cursor/test-fc74',
  body: 'Builder-family: cursor\nBuilder-session: JOVI-42\n',
  authorLogin: 'cursor[bot]',
};

test('resolveWriterAgentId accepts Capy thread codes and bc ids', () => {
  assert.equal(
    resolveWriterAgentId({
      body: 'Builder-family: cursor\nBuilder-session: JOVI-123\n',
    }),
    'JOVI-123'
  );
  assert.ok(isValidBuilderSessionId('bc-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'));
  assert.equal(
    resolveWriterAgentId({
      body: '<!-- agent-session: JOVI-9 -->\nBuilder-family: cursor\n',
    }),
    'JOVI-9'
  );
});

test('Review-pending in PR body does not waive cross-family admission', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: {
      ...agentPr,
      body: `${agentPr.body}\nReview-pending: review pending: no other family\n`,
    },
    headSha: HEAD,
    comments: [],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('non-Capy comment with skip note does not waive admission', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: CAPY_REVIEW_SKIP_NOTE, authorLogin: 'itstimwhite' }],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('machine-identity skip note does not waive cross-family admission', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: CAPY_REVIEW_SKIP_NOTE, authorLogin: 'cursor[bot]' }],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('capy skip-note comment does not waive gate (credits hold until review)', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: CAPY_REVIEW_SKIP_NOTE, authorLogin: 'capy-ai[bot]' }],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('latest exact-head Capy findings beat an earlier clean review', () => {
  const attestation = formatCrossFamilyAttestation({
    headSha: HEAD,
    writerFamily: 'cursor',
    reviewerFamily: 'anthropic',
    writerAgentId: 'bc-11111111-2222-3333-4444-555555555555',
    reviewerAgentId: 'bc-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    reviewerModel: 'claude-sonnet',
    reviewedAt: '2026-12-31T10:00:00.000Z',
  });
  const deny = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: attestation, authorLogin: 'gemini-code-assist[bot]' }],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T10:00:00Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Advisory review by claude-sonnet, a Capy agent\n\nCapy found no issues.',
      },
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T19:00:00Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found 2 potential issues (2 medium).',
      },
    ],
  });
  assert.equal(deny.allowed, false);
  assert.equal(deny.reason, 'capy-review-has-findings');
});

test('stale @codex trigger on an old head does not hold a new head', () => {
  const inFlight = crossFamilyReviewInFlight({
    headSha: HEAD,
    comments: [
      {
        body: '@codex review',
        authorLogin: 'itstimwhite',
        createdAt: '2026-12-31T10:00:00Z',
      },
    ],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: OLD_HEAD,
        submitted_at: '2026-12-31T10:05:00Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.',
      },
    ],
    prBody: agentPr.body,
  });
  assert.equal(inFlight, false);
});

test('Capy found no issues with an informational note is not a summary finding', () => {
  const body =
    'Capy found no issues. It also left 1 note, which you can read in Capy.';
  assert.equal(capyReviewHasFindings(body), false);
  assert.equal(capyReviewHasNoFindings(body), true);
});

test('exact-head Capy no issues plus note does not deny for capy-review-has-findings', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body: '@capy review',
        authorLogin: 'itstimwhite',
        createdAt: '2026-12-31T20:32:43Z',
      },
    ],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T20:34:33Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues. It also left 1 note, which you can read in Capy.',
      },
    ],
    reviewThreads: [],
  });
  assert.notEqual(result.reason, 'capy-review-has-findings');
});

test('unresolved Capy finding on an older head still holds after GitHub re-pin', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T20:34:33Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.',
      },
    ],
    reviewThreads: [
      {
        isResolved: false,
        isOutdated: false,
        commitOid: OLD_HEAD,
        authorLogin: 'capy-ai',
        body: '### Stale finding\n\n<!-- capy:finding:01REPINHEADTEST -->',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-unresolved-review-thread');
});

const pinBumpPr = {
  headRefName: 'compounding/ci-pin-539f6137',
  title: 'chore(ci): bump company guards pin to 539f6137',
  body: '',
  authorLogin: 'jovie-bot[bot]',
};

test('jovie-bot ci-pin PRs require exact-head Capy even though they are not agent PRs', () => {
  assert.equal(requiresExactHeadCapyReview(pinBumpPr), true);
  const deny = evaluateCrossFamilyLaneAdmission({
    pr: pinBumpPr,
    headSha: HEAD,
    comments: [],
    reviews: [],
  });
  assert.equal(deny.allowed, false);
  assert.equal(deny.reason, 'no-valid-cross-family-review');
});

test('jovie-bot ci-pin PRs admit on exact-head capy-ai no-findings without writer family', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: pinBumpPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2027-01-01T22:58:10Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.',
      },
    ],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'cross-family-capy-native-review');
});

test('jovie-bot ci-pin Capy on a different SHA does not admit', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: pinBumpPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: OLD_HEAD,
        submitted_at: '2027-01-01T22:58:10Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('@capy trigger waits for an exact-head Capy review', () => {
  const inFlight = crossFamilyReviewInFlight({
    headSha: HEAD,
    comments: [
      {
        body: '@capy review',
        authorLogin: 'itstimwhite',
        createdAt: '2026-12-31T19:20:00Z',
      },
    ],
    reviews: [],
    prBody: agentPr.body,
  });
  assert.equal(inFlight, true);
});
