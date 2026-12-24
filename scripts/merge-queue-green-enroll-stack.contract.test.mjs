import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  candidate,
  current,
  fixture,
  sha,
} from './lib/__tests__/helpers/green-enroll-fixture.mjs';

const enqueue = { id: 'PR_1', oid: sha };

test('JOV-17568: a green stack root without a native link enrolls directly', async () => {
  const result = await fixture();
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.unstacks, []);
});

test('JOV-17568: a root with a native link is unlinked once, then enrolls', async () => {
  const result = await fixture({ stackNumber: 42 });
  assert.deepEqual(result.unstacks, [
    { owner: 'JovieInc', repo: 'Jovie', stack_number: 42 },
  ]);
  assert.deepEqual(result.mutations, [enqueue, enqueue]);
  assert.deepEqual(result.warnings, []);
  assert.ok(result.notices.some(line => /ENQUEUED #1 /.test(line)));
});

test('JOV-17568: children stay out until they are ready on main', async () => {
  for (const child of [
    { isDraft: true, baseRefName: 'feat/root' },
    { isDraft: false, baseRefName: 'feat/root' },
    { isDraft: true, baseRefName: 'main' },
  ]) {
    const result = await fixture({
      roster: [candidate(1), candidate(2)],
      overrides: { 2: child },
      stackNumber: 42,
    });
    assert.deepEqual(result.mutations, [enqueue, enqueue]);
    assert.equal(result.unstacks.length, 1);
  }
});

test('JOV-17568: a held or parked root keeps its link and stays out', async () => {
  for (const held of [
    { isDraft: true },
    {
      labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 'hold' }] },
    },
  ]) {
    const result = await fixture({ stackNumber: 42, overrides: { 1: held } });
    assert.deepEqual(result.mutations, []);
    assert.deepEqual(result.unstacks, []);
  }
});

test('JOV-17568: a root that changes after the refusal is not unlinked', async () => {
  const effects = {};
  const result = await fixture({
    stackNumber: 42,
    effectSink: effects,
    readCurrentSnapshot: number => ({
      ...current(number),
      isDraft: effects.mutations.length > 0,
    }),
  });
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.unstacks, []);
});

test('JOV-17568: other refusals and a failed unlink are reported, not retried', async () => {
  const other = await fixture({ mutationError: new Error('head changed') });
  assert.deepEqual(other.mutations, [enqueue]);
  assert.deepEqual(other.unstacks, []);

  const locked = await fixture({
    stackNumber: 42,
    unstackError: new Error('Validation failed'),
  });
  assert.deepEqual(locked.mutations, [enqueue]);
  assert.equal(locked.unstacks.length, 1);
  assert.match(locked.warnings[0], /#1 stack link not removed: Validation/);
  assert.match(locked.warnings[1], /#1 not enqueued: .*part of a stack/s);
});
