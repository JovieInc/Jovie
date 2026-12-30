import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fixture,
  requiredGreenWake,
  sha,
} from './helpers/green-enroll-fixture.mjs';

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
