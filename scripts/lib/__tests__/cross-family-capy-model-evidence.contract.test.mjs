import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCrossFamilyLaneAdmission } from '../cross-family-lane-admission.mjs';

const HEAD = 'ac15d1860d52c019c9452fe38bc8e09eb4f5f5b9';
const OLD_HEAD = 'b'.repeat(40);
const agentPr = {
  headRefName: 'cursor/test-fc74',
  body: 'Builder-family: cursor\nBuilder-session: JOVI-42\n',
  authorLogin: 'cursor[bot]',
};

const cleanReview = {
  state: 'COMMENTED',
  commit_id: HEAD,
  submitted_at: '2026-12-31T20:34:33Z',
  user: { login: 'capy-ai[bot]' },
  body: 'Capy found no issues.',
};
const everydayChange = {
  pr: { ...agentPr, body: `Builder-model: cursor/composer\n${agentPr.body}` },
  headSha: HEAD,
  comments: [],
  reviews: [cleanReview],
  reviewThreads: [],
  inlineComments: [],
  changedFiles: {
    baseSha: OLD_HEAD,
    headSha: HEAD,
    count: 1,
    files: [{ filename: 'apps/web/styles/theme.css', status: 'modified' }],
  },
};
const openAiWriter = {
  ...agentPr,
  body: 'Builder-model: openai/gpt-6.3-astra\nBuilder-family: openai\nBuilder-session: JOVI-42',
};

for (const { provider, pr, allowed, reason } of [
  {
    provider: 'OpenAI',
    pr: everydayChange.pr,
    allowed: true,
    reason: 'cross-family-capy-native-review',
  },
  {
    provider: 'OpenAI',
    pr: openAiWriter,
    allowed: false,
    reason: 'same-family',
  },
  {
    provider: 'Grok',
    pr: everydayChange.pr,
    allowed: false,
    reason: 'capy-review-grok-model',
  },
  {
    provider: 'Future Labs',
    pr: everydayChange.pr,
    allowed: false,
    reason: 'capy-review-model-unverifiable',
  },
]) {
  test(`full unavailable-ID ${provider} footer for ${pr === openAiWriter ? 'OpenAI' : 'Cursor'} builder`, () => {
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      pr,
      reviews: [
        {
          ...cleanReview,
          body: `${cleanReview.body}\nReviewer-model: ${provider} model, exact ID unavailable`,
        },
      ],
    });
    assert.equal(verdict.allowed, allowed, verdict.reason);
    assert.equal(verdict.reason, reason);
  });
}

for (const named of [true, false]) {
  test(`older same-family declaration ${named ? 'does not veto a named current review' : 'still holds an unnamed current review'}`, () => {
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      pr: openAiWriter,
      reviews: [
        {
          ...cleanReview,
          commit_id: OLD_HEAD,
          submitted_at: '2026-12-30T20:34:33Z',
          body: `${cleanReview.body}\nReviewer-model: openai/gpt-6.3-astra`,
        },
        {
          ...cleanReview,
          body: named
            ? `${cleanReview.body}\nReviewer-model: anthropic/claude-opus-5-5`
            : cleanReview.body,
        },
      ],
    });
    assert.equal(verdict.allowed, named, verdict.reason);
    assert.equal(
      verdict.reason,
      named ? 'cross-family-capy-native-review' : 'same-family'
    );
  });
}

for (const [provider, reason] of [
  ['Grok', 'capy-review-grok-model'],
  ['xAI', 'capy-review-grok-model'],
  ['Future Labs', 'capy-review-model-unverifiable'],
]) {
  test(`explicit unavailable ${provider} model is not unnamed`, () => {
    const body = `Capy found no issues\n\nReviewed by a ${provider} model, exact ID unavailable`;
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      reviews: [{ ...cleanReview, body }],
    });
    assert.equal(verdict.allowed, false, verdict.reason);
    assert.equal(verdict.reason, reason);
  });
}

test('separate OpenAI provider comment holds the same-family builder on an everyday file', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    pr: openAiWriter,
    comments: [
      {
        authorLogin: 'capy-ai[bot]',
        body: 'OpenAI model, exact ID unavailable',
      },
    ],
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'same-family');
});

test('unknown model statement in a Capy issue or inline comment is not unnamed', () => {
  const body = 'Future Labs model, exact ID unavailable';
  for (const evidence of [
    { comments: [{ authorLogin: 'capy-ai', body }] },
    { inlineComments: [{ user: cleanReview.user, body }] },
  ]) {
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      ...evidence,
    });
    assert.equal(verdict.allowed, false, verdict.reason);
    assert.equal(verdict.reason, 'capy-review-model-unverifiable');
  }
});

test('recognized provenance cannot mask a second explicit unknown declaration', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    reviews: [
      {
        ...cleanReview,
        body: `${cleanReview.body}\nReviewer-family: anthropic\nReviewer-provider: Future Labs`,
      },
    ],
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'capy-review-model-unverifiable');
});

test('ordinary Capy badge and note prose are not model declarations', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    reviews: [
      {
        ...cleanReview,
        body: `${cleanReview.body}\n\nLeft 1 note about the data model.\n<!-- capy-badge:start -->\nCapy review badge\n<!-- capy-badge:end -->`,
      },
    ],
  });
  assert.equal(verdict.allowed, true, verdict.reason);
  assert.equal(verdict.reason, 'capy-clean-review-everyday');
});
