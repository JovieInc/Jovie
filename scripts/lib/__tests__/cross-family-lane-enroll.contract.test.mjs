import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { LANE_CROSS_FAMILY_REVIEWER_LOGINS } from '../cross-family-lane-admission.mjs';
import {
  fixture,
  requiredGreenWake,
  sha,
} from './helpers/green-enroll-fixture.mjs';

test('lane allowlist is Capy only and fails if Codex re-enters', () => {
  assert.deepEqual([...LANE_CROSS_FAMILY_REVIEWER_LOGINS], ['capy-ai']);
  assert.equal(
    LANE_CROSS_FAMILY_REVIEWER_LOGINS.includes('chatgpt-codex-connector'),
    false
  );
  assert.equal(
    execFileSync(
      'git',
      ['hash-object', 'scripts/lib/cross-family-review.mjs'],
      {
        encoding: 'utf8',
      }
    ).trim(),
    '1ab08606bc3712f034f4e2e03ca76956730f4dfe'
  );
});

const WRITER_SESSION = 'bc-a65f89a0-a996-5462-b259-0afc9211b140';
const agentHead = {
  headRefName: 'cursor/growth-neon-surfaces-827e',
  body: `Builder-family: cursor\nBuilder-session: ${WRITER_SESSION}\n`,
  author: { login: 'cursor[bot]' },
};

test('green enroll holds an agent PR with no cross-family APPROVE', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(message =>
      message.includes('no-valid-cross-family-review')
    )
  );
});

test('green enroll holds an agent PR while Codex review is in flight', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
    issueComments: [
      {
        body: '@codex review',
        user: { login: 'jovie-bot[bot]' },
        created_at: '2026-12-30T17:40:00.000Z',
        updated_at: '2026-12-30T17:40:00.000Z',
      },
    ],
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(message =>
      message.includes('cross-family-review-in-flight')
    )
  );
});

test('green enroll admits an agent PR with exact-head Capy APPROVE on Claude', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
    pullReviews: [
      {
        state: 'APPROVED',
        commit_id: sha,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Advisory review by Claude Opus 5.6, a Capy agent, posted as `capy-ai[bot]`.',
      },
    ],
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('green enroll holds an agent PR when Capy APPROVE ran on Grok', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
    pullReviews: [
      {
        state: 'APPROVED',
        commit_id: sha,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Advisory review by Grok 4.7, a Capy agent, posted as `capy-ai[bot]`.',
      },
    ],
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(message => message.includes('capy-review-grok-model'))
  );
});

test('green enroll holds an agent PR when review reads fail', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
    failReviewRead: true,
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(message =>
      message.includes('cross-family-review-unreadable')
    )
  );
});

test('green enroll admits exact-head Capy COMMENTED no-findings on Claude', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
    pullReviews: [
      {
        state: 'COMMENTED',
        commit_id: sha,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.\nReviewer-model: Claude Opus 5.6\n',
      },
    ],
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('green enroll holds live Capy COMMENTED no-findings with no model', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
    pullReviews: [
      {
        state: 'COMMENTED',
        commit_id: sha,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.\n',
      },
    ],
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(message =>
      message.includes('capy-review-model-missing')
    )
  );
});

test('green enroll holds an agent PR with exact-head Codex APPROVE', async () => {
  const result = await fixture({
    ...requiredGreenWake,
    overrides: { 1: agentHead },
    pullReviews: [
      {
        state: 'APPROVED',
        commit_id: sha,
        submitted_at: '2026-12-30T16:00:00.000Z',
        user: { login: 'chatgpt-codex-connector[bot]' },
        body: '',
      },
    ],
  });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(message =>
      message.includes('no-valid-cross-family-review')
    )
  );
});
