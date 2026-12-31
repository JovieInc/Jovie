import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadGithubComments,
  mergesNeedingCommentFetch,
} from './clean-merges.mjs';
import { buildReport, maturityAtMs } from './lib/clean-merges.mjs';

const mergeSha = '696ef4a2e744a95f63302444610de1f50dbf92cd';
const mergedAt = '2026-12-20T04:05:26Z';

test('mergesNeedingCommentFetch uses the 7d report window, not 72h', () => {
  const nowMs = Date.parse('2026-12-31T00:00:00Z');
  const stub = (pr, mergedAt) => ({
    pr,
    ts: Math.floor(Date.parse(mergedAt) / 1000),
    sha: mergeSha,
    subject: `stub (#${pr})`,
    mergeBody: '',
    body: '',
    prBody: '',
    prBodyFetchStatus: 'not_attempted',
    mergedAt,
    builderFamily: '',
    comments: [],
    commentsFetchStatus: 'not_attempted',
  });
  const young = stub(1, '2026-12-30T12:00:00Z');
  const matureInWindow = stub(2, '2026-12-25T12:00:00Z');
  const outsideWindow = stub(3, '2025-12-01T12:00:00Z');
  const selected = mergesNeedingCommentFetch(
    [young, matureInWindow, outsideWindow],
    nowMs
  );
  assert.deepEqual(
    selected.map(row => row.pr),
    [1, 2]
  );
});

test('loader path: mature merge with qualifying review is clean', async () => {
  const nowMs = maturityAtMs(mergedAt) + 60_000;
  const review = {
    body: [
      '## Independent cross-family review (Gemini Neon, retrospective)',
      `- **Reviewed commit:** squash \`${mergeSha.slice(0, 12)}\``,
      '- **Verdict:** `APPROVE`',
    ].join('\n'),
    createdAt: '2026-12-20T05:00:00Z',
    user: 'cursor[bot]',
  };
  const merges = [
    {
      pr: 9001,
      ts: Math.floor(Date.parse(mergedAt) / 1000),
      sha: mergeSha,
      subject: 'feat: example (#9001)',
      body: '',
      mergedAt,
      builderFamily: 'xai',
      comments: [],
      commentsFetchStatus: 'not_attempted',
    },
  ];

  const github = {
    batch: async keys =>
      new Map(
        keys.map(key => [
          key,
          {
            body: '<!-- agent-pr-build/v1 {"builderFamily":"xai"} -->',
            mergedAt,
            mergeCommit: { oid: mergeSha },
          },
        ])
      ),
    paginate: async () => [review],
  };

  await loadGithubComments(merges, nowMs, {
    github,
    repo: 'JovieInc/Jovie',
    useCache: false,
  });
  assert.equal(merges[0].commentsFetchStatus, 'ok');

  const report = buildReport({ merges, nowMs });
  const row = report.verdicts.find(v => v.pr === 9001);
  assert.equal(row?.verdict, 'clean');
  assert.equal(row?.reason, 'qualifying-approve-matured');
  assert.equal(report.d7.reviewed, 1);
  assert.equal(report.d7.cleanRate, 1);
  assert.equal(report.d7.cleanRateReason, null);
});

test('failed comment fetch is comments-fetch-failed, not missing review', async () => {
  const nowMs = maturityAtMs(mergedAt) + 60_000;
  const merges = [
    {
      pr: 9002,
      ts: Math.floor(Date.parse(mergedAt) / 1000),
      sha: mergeSha,
      subject: 'feat: other (#9002)',
      body: '',
      mergedAt,
      comments: [],
      commentsFetchStatus: 'not_attempted',
    },
  ];
  const github = {
    batch: async keys =>
      new Map(
        keys.map(key => [key, { mergedAt, mergeCommit: { oid: mergeSha } }])
      ),
    paginate: async () => {
      throw new Error('shed');
    },
  };
  await loadGithubComments(merges, nowMs, {
    github,
    repo: 'JovieInc/Jovie',
    useCache: false,
  });
  assert.equal(merges[0].commentsFetchStatus, 'failed');
  const report = buildReport({ merges, nowMs });
  const row = report.verdicts.find(v => v.pr === 9002);
  assert.equal(row?.reason, 'comments-fetch-failed');
});
