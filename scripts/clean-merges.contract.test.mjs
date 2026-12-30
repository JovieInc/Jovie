import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReport,
  classifyMerge,
  findFixForwards,
  isQualifyingReview,
  parsePostMergeReview,
  summarizeWindow,
} from './lib/clean-merges.mjs';

const H = 3600;
const mergeSha = '696ef4a2e744a95f63302444610de1f50dbf92cd';

test('unreviewed merges stay unverified and do not count as clean', () => {
  const row = classifyMerge({
    pr: 1,
    mergeSha,
    mergedAt: '2026-12-30T04:05:26Z',
    builderFamily: 'xai',
    reviews: [],
    fixForwards: [],
  });
  assert.equal(row.verdict, 'unverified');
  const summary = summarizeWindow([row], 24);
  assert.equal(summary.clean, 0);
  assert.equal(summary.cleanMergesPerHour, 0);
  assert.equal(summary.mergesPerHour, Number((1 / 24).toFixed(3)));
});

test('a Neon APPROVE of the merge commit is clean when the builder is not google', () => {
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
    { mergeSha, mergedAt: '2026-12-30T04:05:26Z' }
  );
  assert.equal(isQualifyingReview(review, 'xai'), true);
  const row = classifyMerge({
    pr: 30266,
    mergeSha,
    mergedAt: '2026-12-30T04:05:26Z',
    builderFamily: 'xai',
    reviews: [review],
    fixForwards: [],
  });
  assert.equal(row.verdict, 'clean');
});

test('a Grok review does not qualify, and a 72h fix-forward makes the origin unclean', () => {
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

  const merges = [
    {
      pr: 30278,
      ts: 0,
      subject: 'JOV-18482: compile-time design-system enforcement (#30278)',
      body: '',
    },
    {
      pr: 30280,
      ts: 2 * H,
      subject: 'fix(a11y): profile drawer opener on presentation swap (#30280)',
      body: 'follow-up to #30278',
    },
  ];
  const forwards = findFixForwards(merges);
  assert.equal(forwards[0].originPr, 30278);
  const row = classifyMerge({
    pr: 30278,
    mergeSha: 'a8509a387647',
    mergedAt: '2026-12-30T12:38:03Z',
    reviews: [],
    fixForwards: forwards,
  });
  assert.equal(row.verdict, 'unclean');
  assert.equal(row.reason, 'fix-forward');
});

test('stacked feature slices are not fix-forwards, and rates cover 24h and 7d', () => {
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
  assert.equal(report.h24.unverified, 2);
  assert.equal(report.d7.mergesPerHour, Number((2 / 168).toFixed(3)));
});
