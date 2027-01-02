import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCrossFamilyLaneAdmission } from '../cross-family-lane-admission.mjs';

/** Live regression: PR #30206 @ 8c947a54, Capy review 6587241429 (2027-01-02). */
const HEAD = '8c947a54f3abedb7b18e6a0a1fd7c29bdf359c71';
const CAPY_REVIEW_BODY = `Capy found no issues. It also left 1 note, which you can read in Capy.

<!-- capy-badge:start -->
<a href="https://capy.ai/pull/JovieInc/Jovie/30206"><picture><source media="(prefers-color-scheme: dark)" srcset="https://capy.ai/badge/neutral-dark.svg"><source media="(prefers-color-scheme: light)" srcset="https://capy.ai/badge/neutral-light.svg"><img alt="Open in Capy" src="https://capy.ai/badge/neutral-light.svg"></picture></a>
<!-- capy-badge:end -->`;

const CAPY_ISSUE_COMMENT = `> Replying to https://github.com/JovieInc/Jovie/pull/30206#issuecomment-8295939202

I left the hold in place and [review 6587241429](https://github.com/JovieInc/Jovie/pull/30206#pullrequestreview-6587241429) unchanged. The completed review for \`${HEAD}\` explicitly records “OpenAI model, exact ID unavailable.” The native review has no model ID either, so I can’t verify a \`Reviewer-model\` value. CI is green on that head.`;

const agentPr = {
  headRefName: 'cursor/some-branch-f4f4',
  body: 'Builder-family: cursor\nBuilder-session: bc-c42e1367-15eb-5c9c-b070-469b2f31f4f4\n',
  authorLogin: 'cursor[bot]',
};

const input = {
  pr: agentPr,
  headSha: HEAD,
  comments: [{ body: CAPY_ISSUE_COMMENT, authorLogin: 'capy-ai[bot]' }],
  reviews: [
    {
      state: 'COMMENTED',
      commit_id: HEAD,
      submitted_at: '2027-01-02T01:24:58Z',
      user: { login: 'capy-ai[bot]' },
      body: CAPY_REVIEW_BODY,
    },
  ],
  reviewThreads: [],
};

test('admits enqueue for #30206 head with clean Capy review 6587241429', () => {
  const result = evaluateCrossFamilyLaneAdmission(input);
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'cross-family-capy-native-review');
  assert.equal(
    /** @type {{ reviewerFamily?: string }} */ (result).reviewerFamily,
    'openai'
  );
});

test('#30206 review evidence holds an OpenAI builder as same-family', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    ...input,
    pr: {
      ...agentPr,
      body: agentPr.body.replace(
        'Builder-family: cursor',
        'Builder-family: openai'
      ),
    },
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'same-family');
});
