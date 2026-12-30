import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  evaluateNeonCrossFamilyLaneAdmission,
  parseNeonCrossFamilyReceipt,
} from '../neon-cross-family-receipt.mjs';

const FIXTURE_DIR = fileURLToPath(
  new URL('./fixtures/neon-cross-family-receipts/', import.meta.url)
);

function loadFixture(name) {
  return readFileSync(`${FIXTURE_DIR}${name}`, 'utf8');
}

const agentPr = {
  headRefName: 'cursor/growth-neon-surfaces-827e',
  body: 'Builder-model: composer-2.5\nBuilder-family: cursor\n',
  authorLogin: 'cursor[bot]',
};

const HEAD_30253 = 'a6e0a3142cfaa62ad61e1629d2f9d64232eb8233';
const HEAD_30278 = '921f9eb75625cfd1c434ef325bef7b8cf7cc63ab';
const HEAD_APPROVE = 'c0ffee00'.repeat(5);

test('parseNeonCrossFamilyReceipt accepts #30253 markdown shape', () => {
  const parsed = parseNeonCrossFamilyReceipt(
    loadFixture('pr-30253-request-changes.md')
  );
  assert.equal(parsed?.verdict, 'REQUEST_CHANGES');
  assert.equal(parsed?.headSha, HEAD_30253);
  assert.equal(parsed?.reviewerModel, 'gemini-4-neon');
});

test('parseNeonCrossFamilyReceipt accepts #30278 markdown shape', () => {
  const parsed = parseNeonCrossFamilyReceipt(
    loadFixture('pr-30278-request-changes.md')
  );
  assert.equal(parsed?.verdict, 'REQUEST_CHANGES');
  assert.equal(parsed?.headSha, HEAD_30278);
  assert.equal(
    parsed?.reviewerAgentId,
    'bc-3e5ffc78-67d3-5ac2-b11b-ec127392d4a0'
  );
});

test('#30253 REQUEST_CHANGES on exact head blocks enqueue', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD_30253,
    comments: [
      {
        body: loadFixture('pr-30253-request-changes.md'),
        createdAt: '2026-12-30T14:40:00.000Z',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'neon-cross-family-request-changes');
});

test('#30278 REQUEST_CHANGES on exact head blocks enqueue', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: {
      headRefName: 'cursor/jov-18482-compile-time-design-297f',
      body: 'Builder-family: cursor\nBuilder-model: composer-2.5\n',
      authorLogin: 'cursor[bot]',
    },
    headSha: HEAD_30278,
    comments: [
      {
        body: loadFixture('pr-30278-request-changes.md'),
        createdAt: '2026-12-30T08:00:00.000Z',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'neon-cross-family-request-changes');
});

test('missing receipt blocks agent PRs', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD_30253,
    comments: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'neon-cross-family-receipt-missing');
});

test('stale APPROVE on older head blocks', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: 'f'.repeat(40),
    comments: [
      {
        body: `## Cross-Family Review Receipt\n\n- **Verdict:** \`APPROVE\`\n- **Exact head SHA:** \`${HEAD_30253}\`\n- **Reviewer:** \`gemini-4-neon\`\n- **Reviewer-agent:** \`bc-3e5ffc78-67d3-5ac2-b11b-ec127392d4a0\`\n`,
        createdAt: '2026-12-30T10:00:00.000Z',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'neon-cross-family-receipt-stale');
});

test('review in flight holds without terminal receipt', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD_30253,
    headCommittedAt: '2026-12-30T14:30:00.000Z',
    comments: [
      {
        body: '## Cross-family review (Gemini Neon) — dispatched for current head',
        createdAt: '2026-12-30T14:35:00.000Z',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'neon-cross-family-review-in-flight');
});

test('exact-head APPROVE from pinned seat allows enqueue', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD_APPROVE,
    comments: [
      {
        body: `## Cross-Family Review Receipt\n\n- **Verdict:** \`APPROVE\`\n- **Exact head SHA:** \`${HEAD_APPROVE}\`\n- **Reviewer:** \`gemini-4-neon\` (\`google\`)\n- **Reviewer-agent:** \`bc-3e5ffc78-67d3-5ac2-b11b-ec127392d4a0\`\n`,
        createdAt: '2026-12-30T15:00:00.000Z',
      },
    ],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'neon-cross-family-approved');
});

test('non-agent PR auto-passes', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: { headRefName: 'hotfix/example', authorLogin: 'itstimwhite' },
    headSha: HEAD_30253,
    comments: [],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'non-agent-pr');
});

test('newer APPROVE overrides older REQUEST_CHANGES on same head', () => {
  const result = evaluateNeonCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD_APPROVE,
    comments: [
      {
        body: `### Cross-family review receipt — \`REQUEST_CHANGES\`\n\n- **Reviewed head SHA:** \`${HEAD_APPROVE}\`\n- **Reviewer:** \`gemini-4-neon\`\n`,
        createdAt: '2026-12-30T14:00:00.000Z',
      },
      {
        body: `## Cross-Family Review Receipt\n\n- **Verdict:** \`APPROVE\`\n- **Exact head SHA:** \`${HEAD_APPROVE}\`\n- **Reviewer:** \`gemini-4-neon\`\n- **Reviewer-agent:** \`bc-3e5ffc78-67d3-5ac2-b11b-ec127392d4a0\`\n`,
        createdAt: '2026-12-30T15:00:00.000Z',
      },
    ],
  });
  assert.equal(result.allowed, true);
});
