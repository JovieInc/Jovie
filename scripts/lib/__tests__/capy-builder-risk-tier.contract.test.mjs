import assert from 'node:assert/strict';
import test from 'node:test';
import { decideCapyReview } from '../capy-review-gate.mjs';
import {
  capyModelAdmission,
  classifyCapyAdmissionRisk,
  crossFamilyReviewInFlight,
  evaluateCrossFamilyLaneAdmission,
  isCapyTriggerAuthor,
  isGrokBuilder,
  parseCapyFindingSeverity,
  parseCapyThreadSeverity,
} from '../cross-family-lane-admission.mjs';

const HEAD = 'ac15d1860d52c019c9452fe38bc8e09eb4f5f5b9';
const OLD_HEAD = 'b'.repeat(40);

const cursorPr = {
  headRefName: 'cursor/test-fc74',
  body: 'Builder-family: cursor\nBuilder-session: JOVI-42\n',
  authorLogin: 'cursor[bot]',
};

const grokPr = {
  headRefName: 'cursor/test-grok-fc74',
  body: 'Builder-family: xai\nBuilder-model: grok-4.6\nBuilder-session: JOVI-42\nReview-round: 1\n',
  authorLogin: 'cursor[bot]',
};

const capyClean = {
  state: 'COMMENTED',
  commit_id: HEAD,
  submitted_at: '2026-12-31T20:34:33Z',
  user: { login: 'capy-ai[bot]' },
  body: 'Capy found no issues. It also left 1 note, which you can read in Capy.',
};

const capyMedium = {
  state: 'COMMENTED',
  commit_id: HEAD,
  submitted_at: '2026-12-31T20:34:33Z',
  user: { login: 'capy-ai[bot]' },
  body: 'Capy found 1 potential issue (1 medium). It also left 1 note, which you can read in Capy.',
};

const capyHigh = {
  state: 'COMMENTED',
  commit_id: HEAD,
  submitted_at: '2026-12-31T20:34:33Z',
  user: { login: 'capy-ai[bot]' },
  body: 'Capy found 1 potential issue (1 high).',
};

const admit = (extra = {}) =>
  evaluateCrossFamilyLaneAdmission({
    pr: cursorPr,
    headSha: HEAD,
    comments: [],
    reviews: [],
    reviewThreads: [],
    files: ['apps/web/components/atoms/Chip.tsx'],
    ...extra,
  });

test('clean Capy review without a model name admits (live Capy provenance)', () => {
  const result = admit({ reviews: [capyClean] });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'cross-family-capy-native-review');
  assert.notEqual(result.reason, 'capy-review-model-missing');
});

test('High vs Medium summary parser is fail-closed on missing breakdown', () => {
  assert.deepEqual(parseCapyFindingSeverity(capyClean.body), {
    findings: false,
    high: 0,
    medium: 0,
    unknown: false,
  });
  assert.deepEqual(parseCapyFindingSeverity(capyMedium.body), {
    findings: true,
    high: 0,
    medium: 1,
    unknown: false,
  });
  assert.deepEqual(parseCapyFindingSeverity(capyHigh.body), {
    findings: true,
    high: 1,
    medium: 0,
    unknown: false,
  });
  assert.equal(
    parseCapyFindingSeverity('Capy found 2 potential issues.').unknown,
    true
  );
  assert.equal(
    parseCapyThreadSeverity('**High**\n<!-- capy:finding:x -->'),
    'high'
  );
  assert.equal(
    parseCapyThreadSeverity('Severity: Medium\n<!-- capy:finding:x -->'),
    'medium'
  );
  assert.equal(
    parseCapyThreadSeverity('### Finding\n<!-- capy:finding:x -->'),
    'unknown'
  );
});

test('db-migrations High findings block every builder', () => {
  const files = ['apps/web/drizzle/0042_add_table.sql'];
  assert.equal(classifyCapyAdmissionRisk(files).high, true);
  assert.ok(classifyCapyAdmissionRisk(files).reasons.includes('db-migrations'));
  const result = admit({
    pr: cursorPr,
    files,
    reviews: [capyHigh],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-has-high-findings');
});

test('db-migrations Medium findings do not block enroll', () => {
  const result = admit({
    files: ['apps/web/drizzle/0042_add_table.sql'],
    reviews: [capyMedium],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'capy-medium-findings-advisory');
  assert.equal(result.followUp, true);
});

test('auth-identity High unresolved unlabeled thread fails closed', () => {
  const result = admit({
    files: ['apps/web/lib/auth/session.ts'],
    reviews: [capyClean],
    reviewThreads: [
      {
        isResolved: false,
        isOutdated: false,
        commitOid: OLD_HEAD,
        authorLogin: 'capy-ai',
        body: '### Finding\n<!-- capy:finding:01AUTHHIGH -->',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-unresolved-review-thread');
});

test('Grok-built non-high-risk PR needs one Capy review', () => {
  const deny = admit({
    pr: grokPr,
    files: ['apps/web/components/atoms/Chip.tsx'],
    reviews: [],
  });
  assert.equal(deny.allowed, false);
  assert.equal(deny.reason, 'no-valid-cross-family-review');

  const allow = admit({
    pr: grokPr,
    files: ['apps/web/components/atoms/Chip.tsx'],
    reviews: [capyClean],
  });
  assert.equal(allow.allowed, true);
});

test('Grok-built non-high-risk 2-round cap files leftover High as Linear follow-up', () => {
  const round1 = admit({
    pr: grokPr,
    files: ['docs/agents/capy-review.md'],
    reviews: [capyHigh],
  });
  assert.equal(round1.allowed, false);
  assert.equal(round1.reason, 'capy-review-has-high-findings');

  const round2 = admit({
    pr: {
      ...grokPr,
      body: `${grokPr.body}Review-round: 2\n`,
    },
    files: ['docs/agents/capy-review.md'],
    reviews: [
      { ...capyHigh, submitted_at: '2026-12-31T10:00:00Z' },
      {
        ...capyHigh,
        submitted_at: '2026-12-31T21:00:00Z',
        body: 'Capy found 1 potential issue (1 high). Still open.',
      },
    ],
  });
  assert.equal(round2.allowed, true);
  assert.equal(round2.reason, 'capy-round-cap-advisory');
  assert.equal(round2.followUp, true);
  assert.equal(round2.linearFollowUp, true);
});

test('chatgpt-codex-connector is never a fallback reviewer', () => {
  const named = capyModelAdmission('chatgpt-codex-connector', 'xai');
  assert.equal(named.ok, false);
  assert.equal(named.reason, 'capy-review-codex-connector');

  const result = admit({
    pr: grokPr,
    files: ['apps/web/components/atoms/Chip.tsx'],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T20:34:33Z',
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: 'Capy found no issues.',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('stall-prevention: bot @capy review is not in-flight; Tim trigger is', () => {
  assert.equal(isCapyTriggerAuthor('cursor[bot]'), false);
  assert.equal(isCapyTriggerAuthor('capy-ai[bot]'), false);
  assert.equal(isCapyTriggerAuthor('itstimwhite'), true);
  assert.equal(isGrokBuilder(grokPr), true);

  assert.equal(
    crossFamilyReviewInFlight({
      headSha: HEAD,
      comments: [
        {
          body: '@capy review',
          authorLogin: 'cursor[bot]',
          createdAt: '2026-12-31T19:20:00Z',
        },
      ],
      reviews: [],
      prBody: cursorPr.body,
    }),
    false
  );
  assert.equal(
    crossFamilyReviewInFlight({
      headSha: HEAD,
      comments: [
        {
          body: '@capy review',
          authorLogin: 'itstimwhite',
          createdAt: '2026-12-31T19:20:00Z',
        },
      ],
      reviews: [],
      prBody: cursorPr.body,
    }),
    true
  );
});

test('0-credit ledger does not stall non-high-risk; high-risk still holds', () => {
  const chip = decideCapyReview({
    files: ['apps/web/components/atoms/Chip.tsx'],
    credits: 0,
  });
  assert.equal(chip.review, false);

  const docs = decideCapyReview({
    files: ['.github/workflows/ci.yml'],
    credits: 0,
  });
  assert.equal(docs.review, false);
  assert.equal(docs.stall, false);
  assert.equal(docs.note, undefined);

  const auth = decideCapyReview({
    files: ['apps/web/lib/auth/session.ts'],
    credits: 0,
  });
  assert.equal(auth.review, false);
  assert.equal(auth.stall, true);
  assert.equal(auth.holdEnroll, true);
  assert.equal(auth.note, undefined);
});

test('cursor non-high-risk PRs enroll without Capy; high-risk PRs do not', () => {
  const advisory = admit({
    files: ['apps/web/components/atoms/Chip.tsx'],
    reviews: [],
  });
  assert.equal(advisory.allowed, true);
  assert.equal(advisory.reason, 'capy-advisory-non-high-risk');

  const blocked = admit({
    files: ['apps/web/lib/auth/session.ts'],
    reviews: [],
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'no-valid-cross-family-review');
});

test('named Grok reviewer model still fails closed on a clean Capy body', () => {
  const result = admit({
    reviews: [
      {
        ...capyClean,
        body: 'Advisory review by grok-4, a Capy agent\n\nCapy found no issues.',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-grok-model');
});
