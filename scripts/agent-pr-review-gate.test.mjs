import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './agent-pr-review-gate.mjs';
import {
  buildFollowUpIssueBody,
  classifyFinding,
  decideRoundCap,
  formatBuilderMetadataBlock,
  MAX_REVIEW_ROUNDS,
  missingBuilderMetadata,
  modelFamily,
  parseAgentPrMetadata,
  REVIEW_PENDING_NOTE,
  selectReviewer,
} from './lib/agent-pr-review.mjs';

test('modelFamily separates builder kinds', () => {
  assert.equal(modelFamily('xai/grok-4.7'), 'xai');
  assert.equal(modelFamily('anthropic/claude-sonnet-5-6'), 'anthropic');
  assert.equal(modelFamily('vercel-ai-gateway/zai/glm-5.3-flash'), 'zai');
});

test('same-family reviewer is rejected and reassigned', () => {
  const chosen = selectReviewer({
    builderModel: 'xai/grok-4.7',
    builderFamily: 'xai',
    reviewerModel: 'xai/grok-5',
    candidates: ['anthropic/claude-haiku-4-5', 'xai/grok-5'],
  });
  assert.equal(chosen.rejectedReason, 'same-family');
  assert.equal(chosen.family, 'anthropic');
  assert.equal(chosen.status, 'assigned');
  assert.equal(chosen.reassigned, true);
});

test('only one family available records review pending', () => {
  const chosen = selectReviewer({
    builderModel: 'xai/grok-4.7',
    builderFamily: 'xai',
    candidates: ['xai/grok-5', 'xai/grok-4.6'],
    available: () => true,
  });
  assert.equal(chosen.status, 'pending-no-family');
  assert.equal(chosen.note, REVIEW_PENDING_NOTE);
});

test('missing builder family is reported for agent PRs', () => {
  const missing = missingBuilderMetadata({
    headRefName: 'cursor/agent-pr-cross-family-review-8414',
    body: 'Refs JOV-18433.\n',
  });
  assert.deepEqual(missing, ['Builder-model', 'Builder-family']);
  const none = missingBuilderMetadata({
    headRefName: 'cursor/foo',
    body: formatBuilderMetadataBlock({
      model: 'composer-2.5',
      family: 'cursor',
    }),
  });
  assert.equal(none.length, 0);
});

test('finding without reproduction is a note', () => {
  assert.equal(
    classifyFinding('Consider renaming this helper for clarity.'),
    'note'
  );
  assert.equal(
    classifyFinding(
      'Failing command: `pnpm test x` — expected 200 got 500\n```text\nFAIL\n```'
    ),
    'defect'
  );
});

test('third round opens a follow-up issue', () => {
  const decision = decideRoundCap({
    round: MAX_REVIEW_ROUNDS + 1,
    findings: [{ text: 'nit: spelling' }, { text: 'could race' }],
  });
  assert.equal(decision.action, 'open-follow-up');
  const body = buildFollowUpIssueBody({
    prNumber: 99,
    prUrl: 'https://github.com/JovieInc/Jovie/pull/99',
    round: 3,
    findings: [
      { text: 'nit' },
      { text: 'expected 1 actual 2\n```\nfail\n```' },
    ],
  });
  assert.match(body, /Follow-up from agent PR #99/);
  assert.match(body, /round 3/);
});

test('parseAgentPrMetadata reads lines and JSON marker', () => {
  const body = formatBuilderMetadataBlock({
    model: 'grok-4.7',
    family: 'xai',
    session: 'bc-abc',
    reviewRound: 2,
  });
  const meta = parseAgentPrMetadata(body);
  assert.equal(meta.builderModel, 'grok-4.7');
  assert.equal(meta.builderFamily, 'xai');
  assert.equal(meta.reviewRound, 2);
  assert.equal(meta.builderSession, 'bc-abc');
});

test('gate main reports missing metadata in report mode', () => {
  const result = main({
    pr: {
      body: '',
      headRefName: 'codex/jov-18433',
      authorLogin: 'cursor-agent',
    },
  });
  assert.equal(result.ok, false);
  assert.ok(result.missingBuilderFields.includes('Builder-model'));
});
