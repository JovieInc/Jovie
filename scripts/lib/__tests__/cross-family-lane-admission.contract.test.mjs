import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  evaluateCrossFamilyLaneAdmission,
  parseCodexReviewState,
} from '../cross-family-lane-admission.mjs';
import { formatCrossFamilyAttestation } from '../cross-family-review.mjs';

const FIXTURE_DIR = fileURLToPath(
  new URL('./fixtures/cross-family-lane/', import.meta.url)
);

function loadFixture(name) {
  return readFileSync(`${FIXTURE_DIR}${name}`, 'utf8');
}

const WRITER_AGENT_ID = 'bc-a65f89a0-a996-5462-b259-0afc9211b140';
const REVIEWER_AGENT_ID = 'bc-b1111111-a111-4111-8111-111111111111';
const HEAD_30253 = 'a6e0a3142cfaa62ad61e1629d2f9d64232eb8233';
const HEAD_30278 = '921f9eb75625cfd1c434ef325bef7b8cf7cc63ab';
const HEAD_30282 = '5453323af45402f2550cab2e226a4e1adee4bf3a';
const HEAD_30029 = '5eb799577c12780cc31eae057339087009ba0e87';
const HEAD = 'c'.repeat(40);

const agentPr = {
  headRefName: 'cursor/growth-neon-surfaces-827e',
  body: `Builder-family: cursor\nBuilder-session: ${WRITER_AGENT_ID}\n`,
  authorLogin: 'cursor[bot]',
};

function codexApprove(headSha = HEAD) {
  return {
    state: 'APPROVED',
    commit_id: headSha,
    submitted_at: '2026-12-30T16:00:00.000Z',
    user: { login: 'chatgpt-codex-connector[bot]' },
    body: '',
  };
}

test('#30253 REQUEST_CHANGES receipt from a shared login holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: { ...agentPr, headRefName: 'cursor/growth-neon-surfaces-827e' },
    headSha: HEAD_30253,
    comments: [
      {
        body: loadFixture('pr-30253-request-changes.md'),
        authorLogin: 'cursor[bot]',
        createdAt: '2026-12-30T14:51:25.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('#30278 REQUEST_CHANGES receipt holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: {
      ...agentPr,
      headRefName: 'cursor/jov-18482-compile-time-design-297f',
    },
    headSha: HEAD_30278,
    comments: [
      {
        body: loadFixture('pr-30278-request-changes.md'),
        authorLogin: 'cursor[bot]',
        createdAt: '2026-12-30T12:30:00.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('#30282 merged before the review finished holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: {
      ...agentPr,
      headRefName: 'cursor/growth-neon-referral-apply-827e',
    },
    headSha: HEAD_30282,
    comments: [],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('#30282 late shared-login receipt still does not admit', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: {
      ...agentPr,
      headRefName: 'cursor/growth-neon-referral-apply-827e',
    },
    headSha: HEAD_30282,
    comments: [
      {
        body: loadFixture('pr-30282-late-approve.md'),
        authorLogin: 'cursor[bot]',
        createdAt: '2026-12-30T15:44:19.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('#30029 merged with no cross-family review holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: {
      headRefName: 'codex/jov-7772-heading-check',
      body: agentPr.body,
      authorLogin: 'itstimwhite',
    },
    headSha: HEAD_30029,
    comments: [],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('missing review holds agent PRs', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('stale native APPROVE on an older head holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [codexApprove('d'.repeat(40))],
  });
  assert.equal(result.allowed, false);
});

test('formal CHANGES_REQUESTED on the current head holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyApprove(
        'Advisory review by Claude Opus 5.6, a Capy agent, posted as `capy-ai[bot]`.'
      ),
      {
        state: 'CHANGES_REQUESTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T16:10:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'blocker',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'request-changes-newer-than-approval');
});

test('Codex running summary holds so the lane cannot race the verdict', () => {
  const body = loadFixture('codex-review-running.md').replaceAll(
    'HEADSHA',
    HEAD
  );
  assert.equal(parseCodexReviewState(body)?.status, 'running');
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body,
        authorLogin: 'chatgpt-codex-connector[bot]',
        createdAt: '2026-12-30T17:42:54.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'cross-family-review-in-flight');
});

test('@codex review trigger without a finished summary holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body: '@codex review',
        authorLogin: 'jovie-bot[bot]',
        createdAt: '2026-12-30T17:40:00.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'cross-family-review-in-flight');
});

test('Codex summary updated after a later @codex review is not stuck in-flight', () => {
  const body = loadFixture('codex-review-completed.md').replaceAll(
    'HEADSHA',
    HEAD
  );
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body,
        authorLogin: 'chatgpt-codex-connector[bot]',
        createdAt: '2026-12-30T17:40:00.000Z',
        updatedAt: '2026-12-30T17:46:00.000Z',
      },
      {
        body: '@codex review',
        authorLogin: 'jovie-bot[bot]',
        createdAt: '2026-12-30T17:42:00.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('Codex completed summary is not an APPROVE the lane can parse', () => {
  const body = loadFixture('codex-review-completed.md').replaceAll(
    'HEADSHA',
    HEAD
  );
  const state = parseCodexReviewState(body);
  assert.equal(state?.status, 'completed');
  assert.equal(state?.commitSha, HEAD);
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body,
        authorLogin: 'chatgpt-codex-connector[bot]',
        createdAt: '2026-12-30T16:34:04.000Z',
      },
    ],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T16:34:10.000Z',
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: loadFixture('codex-review-commented.md'),
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('exact-head native APPROVE from Codex holds; Codex is not a fallback', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [codexApprove()],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('same-family Codex APPROVE holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: {
      headRefName: 'cursor/openai-writer',
      body: `Builder-family: openai\nBuilder-session: ${WRITER_AGENT_ID}\n`,
      authorLogin: 'cursor[bot]',
    },
    headSha: HEAD,
    comments: [],
    reviews: [codexApprove()],
  });
  assert.equal(result.allowed, false);
});

test('Codex attestation on the exact head holds; Codex is not accepted', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body: formatCrossFamilyAttestation({
          headSha: HEAD,
          writerFamily: 'cursor',
          reviewerFamily: 'openai',
          writerAgentId: WRITER_AGENT_ID,
          reviewerAgentId: REVIEWER_AGENT_ID,
        }),
        authorLogin: 'chatgpt-codex-connector[bot]',
        createdAt: '2026-12-30T16:00:00.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('non-agent PR auto-passes', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: { headRefName: 'hotfix/example', authorLogin: 'itstimwhite' },
    headSha: HEAD,
    comments: [],
    reviews: [],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'non-agent-pr');
});

function capyApprove(body, headSha = HEAD) {
  return {
    state: 'APPROVED',
    commit_id: headSha,
    submitted_at: '2026-12-30T16:00:00.000Z',
    user: { login: 'capy-ai[bot]' },
    body,
  };
}

test('exact-head Capy APPROVE on a non-Grok model admits', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyApprove(
        'Advisory review by Claude Opus 5.6, a Capy agent, posted as `capy-ai[bot]`.'
      ),
    ],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'cross-family-capy-native-review');
});

test('exact-head Capy APPROVE with Reviewer-model Claude admits', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [capyApprove('Reviewer-model: Claude Opus 5.6\nVerdict: approve')],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'cross-family-capy-native-review');
});

test('Capy APPROVE on a Grok model holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyApprove(
        'Advisory review by Grok 4.7, a Capy agent, posted as `capy-ai[bot]`.'
      ),
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-grok-model');
});

test('Capy APPROVE with no review model holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [capyApprove('Capy found no issues.')],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-model-missing');
});

test('Capy COMMENTED found-no-issues is not an APPROVE the lane can parse', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues. It also left 1 note, which you can read in Capy.',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('stale Capy APPROVE on an older head holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyApprove(
        'Advisory review by Claude Opus 5.6, a Capy agent, posted as `capy-ai[bot]`.',
        'd'.repeat(40)
      ),
    ],
  });
  assert.equal(result.allowed, false);
});

test('@capy review trigger without a finished Capy review holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body: '@capy review',
        authorLogin: 'jovie-bot[bot]',
        createdAt: '2026-12-30T17:40:00.000Z',
      },
    ],
    reviews: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'cross-family-review-in-flight');
});

test('Capy REQUEST_CHANGES on the current head holds', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      capyApprove(
        'Advisory review by Claude Opus 5.6, a Capy agent, posted as `capy-ai[bot]`.'
      ),
      {
        state: 'CHANGES_REQUESTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T16:10:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Advisory review by Claude Opus 5.6, a Capy agent.',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'request-changes-newer-than-approval');
});

test('lane admission has no warn-only mode and no override flag', () => {
  const source = readFileSync(
    fileURLToPath(
      new URL('../cross-family-lane-admission.mjs', import.meta.url)
    ),
    'utf8'
  );
  assert.equal(source.includes('process.env'), false);
  assert.match(source, /no warn-only mode and no override flag/);
  const enroll = readFileSync(
    fileURLToPath(
      new URL(
        '../../../.github/workflows/merge-queue-green-enroll.yml',
        import.meta.url
      )
    ),
    'utf8'
  );
  assert.match(
    enroll,
    /if \(!crossFamilyAdmission\.allowed\) \{\s*core\.notice\(`HELD #\$\{pr\.number\}@\$\{pr\.headRefOid\}: \$\{crossFamilyAdmission\.reason\}`\);\s*receipt\(pr, 'held', crossFamilyAdmission\.reason\);\s*continue;/
  );
  const backend = readFileSync(
    fileURLToPath(
      new URL('../merge-queue-enroll-assertions.mjs', import.meta.url)
    ),
    'utf8'
  );
  assert.match(backend, /cross_family_hold/);
  const rearm = readFileSync(
    fileURLToPath(
      new URL('../../merge-group-victim-rearm.mjs', import.meta.url)
    ),
    'utf8'
  );
  assert.match(rearm, /if \(neonAdmission && !neonAdmission\.allowed\)/);
});
