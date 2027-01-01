import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import {
  evaluateCrossFamilyLaneAdmission,
  LANE_CROSS_FAMILY_REVIEWER_LOGINS,
} from '../cross-family-lane-admission.mjs';

const WRITER_AGENT_ID = 'bc-a65f89a0-a996-5462-b259-0afc9211b140';
const HEAD = 'c'.repeat(40);
const LIVE_NO_FINDINGS = `Capy found no issues.

<!-- capy-badge:start -->
<a href="https://capy.ai/pull/JovieInc/Jovie/30287">Open in Capy</a>
<!-- capy-badge:end -->`;

const agentPr = {
  headRefName: 'cursor/growth-neon-surfaces-827e',
  body: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
  authorLogin: 'cursor[bot]',
};

function capyReview(body, extras = {}) {
  return {
    state: extras.state ?? 'COMMENTED',
    commit_id: extras.headSha ?? HEAD,
    submitted_at: extras.submittedAt ?? '2026-12-30T16:00:00.000Z',
    user: { login: extras.login ?? 'capy-ai[bot]' },
    body,
  };
}

test('lane allowlist is Capy only and fails if Codex re-enters', () => {
  assert.deepEqual([...LANE_CROSS_FAMILY_REVIEWER_LOGINS], ['capy-ai']);
  assert.equal(
    LANE_CROSS_FAMILY_REVIEWER_LOGINS.includes('chatgpt-codex-connector'),
    false
  );
  assert.equal(
    execFileSync(
      'git',
      ['hash-object', 'scripts/lib/cross-family-review.mjs'],
      {
        encoding: 'utf8',
      }
    ).trim(),
    '1ab08606bc3712f034f4e2e03ca76956730f4dfe'
  );
});

test('exact-head Capy COMMENTED no-findings with a non-Grok model admits', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyReview(`${LIVE_NO_FINDINGS}\nReviewer-model: Claude Opus 5.6\n`),
    ],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'cross-family-capy-native-review');
});

test('live Capy COMMENTED no-findings with no model holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [capyReview(LIVE_NO_FINDINGS)],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-model-missing');
});

test('Capy COMMENTED no-findings on a Grok model holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [capyReview(`${LIVE_NO_FINDINGS}\nReviewer-model: Grok 4.7\n`)],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-grok-model');
});

test('Capy COMMENTED findings hold even when a non-Grok model is named', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyReview(
        'Advisory review by Claude Opus 5.6, a Capy agent, posted as `capy-ai[bot]`.\n\n**Verdict: not approved yet.**\n\n### Needs a change\n'
      ),
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-has-findings');
});

test('stale Capy COMMENTED no-findings on an older head holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyReview(`${LIVE_NO_FINDINGS}\nReviewer-model: Claude Opus 5.6\n`, {
        headSha: 'd'.repeat(40),
      }),
    ],
  });
  assert.equal(result.allowed, false);
});
