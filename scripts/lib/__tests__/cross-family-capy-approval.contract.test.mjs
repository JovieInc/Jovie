import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCrossFamilyLaneAdmission } from '../cross-family-lane-admission.mjs';
import { formatCrossFamilyAttestation } from '../cross-family-review.mjs';

const headSha = 'a'.repeat(40);
const oldHead = 'b'.repeat(40);
const authorLogin = 'capy-ai[bot]';
const crossFamily = 'anthropic/claude-opus-5-6';
const sameFamily = 'openai/gpt-6.3-astra';
const writerSession = 'bc-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const pr = {
  headRefName: 'capy/jov-18734-exact-head-capy-approval',
  authorLogin: 'itstimwhite',
  body: `Builder-model: ${sameFamily}\nBuilder-family: openai\nBuilder-session: ${writerSession}`,
};
const cleanReview = {
  state: 'COMMENTED',
  commit_id: headSha,
  submitted_at: '2027-01-01T00:00:00Z',
  user: { login: authorLogin },
  body: 'Capy found no issues.',
};
const namedReview = {
  ...cleanReview,
  body: `${cleanReview.body}\nReviewer-model: ${crossFamily}`,
};
const input = { pr, headSha, reviewThreads: [], inlineComments: [] };
const signed = (sha = headSha, verdict = 'Verdict: approved') => ({
  authorLogin,
  body: `Advisory review by ${crossFamily}, a Capy agent\n\nHead: ${sha}\n${verdict}`,
});
const attested = {
  authorLogin,
  body: formatCrossFamilyAttestation({
    headSha,
    writerFamily: 'openai',
    reviewerFamily: 'anthropic',
    writerAgentId: writerSession,
    reviewerAgentId: 'bc-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    reviewerModel: crossFamily,
    reviewedAt: '2027-01-01T00:01:00Z',
  }),
};
const inline = (body, original_commit_id = headSha) => ({
  body,
  original_commit_id,
  commit_id: headSha,
  user: { login: authorLogin },
});

const cases = [
  {
    name: 'signed not approved',
    comments: [signed(headSha, 'Verdict: not approved')],
  },
  { name: 'signed for an old head', comments: [signed(oldHead)] },
  { name: 'signed without a verdict', comments: [signed(headSha, '')] },
  {
    name: 'signed with an uncertain verdict',
    comments: [signed(headSha, 'Verdict: unsure')],
  },
  {
    name: 'signed with contradictory verdicts',
    comments: [signed(headSha, 'Verdict: approved\nVerdict: not approved')],
  },
  {
    name: 'same-head no vetoes a signed approval',
    comments: [signed(), signed(headSha, 'Verdict: not approved')],
  },
  {
    name: 'same-head no vetoes a native approval',
    reviews: [namedReview],
    comments: [signed(headSha, 'Verdict: not approved')],
  },
  {
    name: 'an old review cannot substitute for a signature',
    reviews: [{ ...namedReview, commit_id: oldHead }, cleanReview],
  },
  {
    name: 'same-family attestation in the native body',
    body: `<!-- cross-family-review/v1 {"reviewerModel":"${sameFamily}"} -->`,
  },
  {
    name: 'same-family receipt in the native body',
    body: `<!-- skill-pack-agent-review/v1 {"reviewer":"${sameFamily}"} -->`,
  },
  {
    name: 'same-family prose in the native body',
    body: 'Reviewed by OpenAI model, exact ID unavailable',
  },
  {
    name: 'same-family inline comment on this head',
    reviews: [namedReview],
    inlineComments: [inline(`Reviewer-model: ${sameFamily}`)],
  },
  {
    name: 'unverifiable second native declaration',
    body: 'Reviewer-model: unknown/model',
  },
  {
    name: 'unreadable inline evidence',
    reviews: [namedReview],
    inlineComments: [inline(`Reviewer-model: ${sameFamily}`, '')],
  },
  {
    name: 'clean signed approval',
    comments: [signed()],
    allowed: true,
  },
  {
    name: 'clean named native review',
    reviews: [namedReview],
    allowed: true,
  },
  {
    name: 'old inline comment does not veto a native approval',
    reviews: [namedReview],
    inlineComments: [inline(`Reviewer-model: ${sameFamily}`, oldHead)],
    allowed: true,
  },
  {
    name: 'old inline comment cannot name a model for an unnamed native review',
    inlineComments: [inline(`Reviewer-model: ${crossFamily}`, oldHead)],
    mainAllowed: false,
  },
  { name: 'no model and no signature', mainAllowed: false },
  {
    name: 'non-Capy signature is ignored',
    comments: [{ ...signed(), authorLogin: 'someone-else' }],
    mainAllowed: false,
  },
  {
    name: 'existing same-family hold stays held',
    reviews: [
      {
        ...namedReview,
        body: `${cleanReview.body}\nReviewer-model: ${sameFamily}`,
      },
    ],
    comments: [signed()],
    mainAllowed: false,
  },
  {
    name: 'a standalone valid structured attestation still admits',
    reviews: [],
    comments: [attested],
    allowed: true,
  },
  {
    name: 'an older same-family review still vetoes a later valid attestation',
    reviews: [
      {
        ...cleanReview,
        commit_id: oldHead,
        body: `${cleanReview.body}\nReviewer-model: ${sameFamily}`,
      },
    ],
    comments: [attested],
    mainAllowed: false,
  },
];

export const approvalCases = cases.map(
  ({ name, body, allowed = false, mainAllowed = true, ...rest }) => ({
    name,
    allowed,
    mainAllowed,
    input: {
      ...input,
      reviews: body
        ? [{ ...namedReview, body: `${namedReview.body}\n${body}` }]
        : [cleanReview],
      ...rest,
    },
  })
);

for (const row of approvalCases) {
  test(row.name, () => {
    const result = evaluateCrossFamilyLaneAdmission(row.input);
    assert.equal(result.allowed, row.allowed, result.reason);
  });
}
