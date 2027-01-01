import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CHECK_NAME,
  runCapyCrossFamilyReviewGate,
} from '../../capy-cross-family-review-gate.mjs';

const HEAD = 'c'.repeat(40);
const agentPr = {
  number: 30285,
  body: 'Builder-family: cursor\nBuilder-session: bc-a65f89a0-a996-5462-b259-0afc9211b140\n',
  head: { sha: HEAD, ref: 'cursor/ci-lane-neon-receipt-gate-297f' },
  user: { login: 'cursor[bot]' },
};

test('check name is Capy Cross-Family Review', () => {
  assert.equal(CHECK_NAME, 'Capy Cross-Family Review');
});

test('required check holds an agent PR with no Capy review', async () => {
  const result = await runCapyCrossFamilyReviewGate({
    context: {
      owner: 'JovieInc',
      repo: 'Jovie',
      prNumber: 30285,
      headSha: HEAD,
      pr: {
        number: 30285,
        body: agentPr.body,
        headRefName: agentPr.head.ref,
        authorLogin: 'cursor[bot]',
      },
    },
    commitMessage: '',
    reviews: [],
    comments: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'no-valid-cross-family-review');
});

test('required check admits exact-head Capy COMMENTED no-findings with Claude', async () => {
  const result = await runCapyCrossFamilyReviewGate({
    context: {
      owner: 'JovieInc',
      repo: 'Jovie',
      prNumber: 30285,
      headSha: HEAD,
      pr: {
        number: 30285,
        body: agentPr.body,
        headRefName: agentPr.head.ref,
        authorLogin: 'cursor[bot]',
      },
    },
    commitMessage: '',
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.\nReviewer-model: Claude Opus 5.6\n',
      },
    ],
    comments: [],
  });
  assert.equal(result.allowed, true);
});

test('required check holds live Capy COMMENTED no-findings with no model', async () => {
  const result = await runCapyCrossFamilyReviewGate({
    context: {
      owner: 'JovieInc',
      repo: 'Jovie',
      prNumber: 30285,
      headSha: HEAD,
      pr: {
        number: 30285,
        body: agentPr.body,
        headRefName: agentPr.head.ref,
        authorLogin: 'cursor[bot]',
      },
    },
    commitMessage: '',
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T19:33:33Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.\n',
      },
    ],
    comments: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-model-missing');
});

test('required check holds exact-head Codex APPROVE', async () => {
  const result = await runCapyCrossFamilyReviewGate({
    context: {
      owner: 'JovieInc',
      repo: 'Jovie',
      prNumber: 30285,
      headSha: HEAD,
      pr: {
        number: 30285,
        body: agentPr.body,
        headRefName: agentPr.head.ref,
        authorLogin: 'cursor[bot]',
      },
    },
    commitMessage: '',
    reviews: [
      {
        state: 'APPROVED',
        commit_id: HEAD,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '',
      },
    ],
    comments: [],
  });
  assert.equal(result.allowed, false);
});

test('enroll controllers no longer hold on the Capy review rule', () => {
  const enroll = readFileSync(
    fileURLToPath(
      new URL(
        '../../../.github/workflows/merge-queue-green-enroll.yml',
        import.meta.url
      )
    ),
    'utf8'
  );
  assert.equal(enroll.includes('evaluateCrossFamilyLaneAdmission'), false);
  assert.equal(enroll.includes('cross-family-lane-admission'), false);
  const backend = readFileSync(
    fileURLToPath(new URL('../../merge-queue-backend.mjs', import.meta.url)),
    'utf8'
  );
  assert.equal(backend.includes('cross_family_hold'), false);
  assert.equal(backend.includes('evaluateCrossFamilyLaneAdmission'), false);
  const rearm = readFileSync(
    fileURLToPath(
      new URL('../../merge-group-victim-rearm.mjs', import.meta.url)
    ),
    'utf8'
  );
  assert.equal(rearm.includes('neonCrossFamilyAdmission'), false);
  const workflow = readFileSync(
    fileURLToPath(
      new URL(
        '../../../.github/workflows/capy-cross-family-review.yml',
        import.meta.url
      )
    ),
    'utf8'
  );
  assert.match(workflow, /name: Capy Cross-Family Review/);
  assert.match(workflow, /node scripts\/capy-cross-family-review-gate\.mjs/);
  assert.match(
    workflow,
    /JovieInc\/ci\/actions\/merge-group-checkout@b129d651068aae6289c539b261dcf1d034067b7f/
  );
  assert.equal(workflow.includes('actions/checkout@'), false);
  assert.equal(workflow.includes('merge-queue-green-enroll'), false);
});
