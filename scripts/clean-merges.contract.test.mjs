import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReportNowMs } from './clean-merges.mjs';
import {
  buildReport,
  classifyMerge,
  FIX_FORWARD_WINDOW_HOURS,
  findFixForwards,
  isMergeMature,
  isQualifyingReview,
  maturityAtMs,
  parsePostMergeReview,
  summarizeWindow,
} from './lib/clean-merges.mjs';

test('parseReportNowMs rejects future report times', () => {
  assert.throws(() => parseReportNowMs('2099-01-01T00:00:00.000Z'), /future/);
});

const H = 3600;
const mergeSha = '696ef4a2e744a95f63302444610de1f50dbf92cd';
const mergedAt = '2026-12-30T04:05:26Z';

test('unreviewed mature merges stay unverified and do not count as clean', () => {
  const matureNow = maturityAtMs(mergedAt) + 60_000;
  const row = classifyMerge({
    pr: 1,
    mergeSha,
    mergedAt,
    builderFamily: 'xai',
    reviews: [],
    fixForwards: [],
    nowMs: matureNow,
  });
  assert.equal(row.verdict, 'unverified');
  const summary = summarizeWindow([row], 24, matureNow);
  assert.equal(summary.clean, 0);
  assert.equal(summary.pending, 0);
  assert.equal(summary.matured, 1);
  assert.equal(summary.reviewed, 0);
  assert.equal(summary.unreviewed, 1);
  assert.equal(summary.cleanRate, null);
  assert.equal(summary.cleanRateReason, 'no-post-merge-reviews');
  assert.equal(summary.cleanMergesPerHour, null);
  assert.equal(summary.mergesPerHour, Number((1 / 24).toFixed(3)));
});

test('cleanRate stays null when review coverage is too low for the window', () => {
  const matureAt = '2020-01-01T00:00:00Z';
  const nowMs = Date.parse('2020-01-10T00:00:00Z');
  const rows = [
    {
      verdict: 'clean',
      hasQualifyingReview: true,
      mature: true,
      mergedAt: matureAt,
    },
    ...Array.from({ length: 49 }, () => ({
      verdict: 'unverified',
      reason: 'missing-post-merge-review',
      hasQualifyingReview: false,
      mature: true,
      mergedAt: matureAt,
    })),
  ];
  const summary = summarizeWindow(rows, 168, nowMs);
  assert.equal(summary.reviewed, 1);
  assert.equal(summary.matured, 50);
  assert.equal(summary.reviewCoverage, 0.02);
  assert.equal(summary.cleanRate, null);
  assert.equal(summary.cleanRateReason, 'review-coverage-too-low');
});

test('unreviewed merges younger than 72h are pending with maturesAt', () => {
  const youngNow =
    Date.parse(mergedAt) + (FIX_FORWARD_WINDOW_HOURS - 1) * H * 1000;
  const row = classifyMerge({
    pr: 1,
    mergeSha,
    mergedAt,
    builderFamily: 'xai',
    reviews: [],
    fixForwards: [],
    nowMs: youngNow,
  });
  assert.equal(row.verdict, 'pending');
  assert.equal(row.maturesAt, new Date(maturityAtMs(mergedAt)).toISOString());
  assert.equal(isMergeMature(mergedAt, youngNow), false);
});

test('a Neon APPROVE is pending until fix-forward window matures', () => {
  const review = parsePostMergeReview(
    {
      createdAt: '2026-12-30T05:56:52Z',
      user: 'cursor[bot]',
      body: [
        '## Independent cross-family review (Gemini Neon, retrospective)',
        '- **Reviewed commit:** squash `696ef4a2e744`',
        '- **Verdict:** `APPROVE`',
      ].join('\n'),
    },
    { mergeSha, mergedAt }
  );
  assert.equal(isQualifyingReview(review, 'xai'), true);

  const justUnder = maturityAtMs(mergedAt) - 60_000;
  const pending = classifyMerge({
    pr: 30266,
    mergeSha,
    mergedAt,
    builderFamily: 'xai',
    reviews: [review],
    fixForwards: [],
    nowMs: justUnder,
  });
  assert.equal(pending.verdict, 'pending');
  assert.equal(pending.reason, 'awaiting-fix-forward-window');

  const justOver = maturityAtMs(mergedAt) + 60_000;
  const clean = classifyMerge({
    pr: 30266,
    mergeSha,
    mergedAt,
    builderFamily: 'xai',
    reviews: [review],
    fixForwards: [],
    nowMs: justOver,
  });
  assert.equal(clean.verdict, 'clean');
  assert.equal(clean.reason, 'qualifying-approve-matured');
});

test('a Grok review does not qualify, and unknown reviewer families never qualify', () => {
  const grok = parsePostMergeReview(
    {
      createdAt: '2026-12-30T15:44:19Z',
      body: '<!-- cross-family-review/v1 {"verdict":"APPROVE","head":"5453323af45402f2550cab2e226a4e1adee4bf3a","reviewer_model":"grok-4.7","family":"xai"} -->',
    },
    {
      mergeSha: '5453323af45402f2550cab2e226a4e1adee4bf3a',
      mergedAt: '2026-12-30T15:38:20Z',
    }
  );
  assert.equal(isQualifyingReview(grok, 'google'), false);

  const unknown = parsePostMergeReview(
    {
      createdAt: '2026-12-30T16:00:00Z',
      body: [
        '<!-- cross-family-review/v1 {"verdict":"APPROVE","head":"696ef4a2e744a95f63302444610de1f50dbf92cd","reviewer_model":"not-a-real-model-9000","family":"not-a-real-model-9000"} -->',
      ].join('\n'),
    },
    { mergeSha, mergedAt }
  );
  assert.equal(isQualifyingReview(unknown, 'xai'), false);
});

test('a 72h fix-forward makes the origin unclean immediately', () => {
  const merges = [
    {
      pr: 30278,
      ts: 0,
      subject: 'JOV-18482: compile-time design-system enforcement (#30278)',
      mergeBody: '',
      body: '',
    },
    {
      pr: 30280,
      ts: 2 * H,
      subject: 'fix(a11y): profile drawer opener on presentation swap (#30280)',
      mergeBody: '',
      body: '',
      prBody: 'follow-up to #30278',
      prBodyFetchStatus: 'ok',
    },
  ];
  const { links: forwards } = findFixForwards(merges, {
    evidenceMode: 'pr-body',
  });
  assert.equal(forwards[0].originPr, 30278);
  assert.equal(forwards[0].strength, 'confirmed');
  const row = classifyMerge({
    pr: 30278,
    mergeSha: 'a8509a387647',
    mergedAt: '2026-12-30T12:38:03Z',
    reviews: [],
    fixForwards: forwards,
    nowMs: maturityAtMs('2026-12-30T12:38:03Z') + 60_000,
  });
  assert.equal(row.verdict, 'unclean');
  assert.equal(row.reason, 'fix-forward');
});

test('stacked feature slices are not fix-forwards; 24h window is all pending', () => {
  const nowMs = Date.parse('2026-12-30T19:20:00Z');
  const report = buildReport({
    nowMs,
    merges: [
      {
        pr: 30250,
        ts: Date.parse('2026-12-30T04:46:29Z') / 1000,
        sha: 'aaa',
        subject: 'feat(growth): loop contract (#30250)',
        body: 'stacked parent for #30254',
        mergedAt: '2026-12-30T04:46:29Z',
        comments: [],
      },
      {
        pr: 30254,
        ts: Date.parse('2026-12-30T05:03:26Z') / 1000,
        sha: 'bbb',
        subject: 'feat(growth): funnel activation stage (#30254)',
        body: 'stacked on #30250',
        mergedAt: '2026-12-30T05:03:26Z',
        comments: [],
      },
    ],
  });
  assert.equal(report.h24.merges, 2);
  assert.equal(report.h24.unclean, 0);
  assert.equal(report.h24.pending, 2);
  assert.equal(report.h24.clean, 0);
  assert.equal(report.h24.cleanRate, null);
  assert.equal(report.d7.mergesPerHour, Number((2 / 168).toFixed(3)));
});
