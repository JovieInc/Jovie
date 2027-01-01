import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCrossFamilyLaneAdmission } from '../cross-family-lane-admission.mjs';

/** Live regression: PR #30331 @ ac15d186, Capy review 6577371899 (2026-12-31). */
const HEAD = 'ac15d1860d52c019c9452fe38bc8e09eb4f5f5b9';
const CAPY_REVIEW_BODY = `Capy found 1 potential issue (1 medium). It also left 1 note, which you can read in Capy.

<!-- capy-badge:start -->
<a href="https://capy.ai/pull/JovieInc/Jovie/30331">Open in Capy</a>
<!-- capy-badge:end -->`;

const agentPr = {
  headRefName: 'cursor/ci-open-pr-cap-bypass-f49b',
  body: 'Builder-family: cursor\nBuilder-session: bc-a65f89a0-a996-5462-b259-0afc9211b140\n',
  authorLogin: 'cursor[bot]',
};

test('Medium Capy findings on #30331 are advisory and do not deny enqueue', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    files: ['scripts/lib/open-pr-cap.mjs'],
    comments: [],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T18:17:53Z',
        user: { login: 'capy-ai[bot]' },
        body: CAPY_REVIEW_BODY,
      },
    ],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'capy-medium-findings-advisory');
});

test('denies enqueue when unresolved High-path Capy thread remains unlabeled', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    files: ['scripts/lib/cross-family-lane-admission.mjs'],
    comments: [],
    reviews: [],
    reviewThreads: [
      {
        isResolved: false,
        isOutdated: false,
        commitOid: HEAD,
        authorLogin: 'capy-ai',
        body: '### Contract finding\n\n<!-- capy:finding:01CONTRACT30331 -->',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-unresolved-review-thread');
});
