import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  candidate,
  current,
  fixture,
  sha,
} from './lib/__tests__/helpers/green-enroll-fixture.mjs';

// Keep the API client's request ledger off this machine's disk.
process.env.JOVIE_API_STATE = 'memory';

const enqueue = { id: 'PR_1', oid: sha };

test('JOV-17568: a green stack root without a native link enrolls directly', async () => {
  const result = await fixture();
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.unstacks, []);
});

test('JOV-18677: a root with a native link is unlinked before the first enqueue', async () => {
  const result = await fixture({ stackNumber: 42 });
  assert.deepEqual(result.unstacks, [42]);
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.warnings, []);
  assert.ok(
    result.notices.some(line => /UNLINKED #1 from GitHub stack 42/.test(line))
  );
  assert.ok(result.notices.some(line => /ENQUEUED #1 /.test(line)));
});

test('JOV-18677: a stacked PR is never enqueued while the native link remains', async () => {
  const locked = await fixture({
    stackNumber: 42,
    unstackStatus: 422,
  });
  assert.equal(locked.unstacks.length, 1);
  assert.deepEqual(locked.mutations, []);
  assert.match(locked.warnings[0], /#1 stack link not removed: .*HTTP 422/);
  assert.match(locked.warnings[1], /#1 not enqueued: .*still linked/);
});

test('JOV-18677: failed unlink releases an unused retry reservation', async () => {
  const locked = await fixture({
    stackNumber: 42,
    unstackStatus: 422,
    statuses: [
      {
        context: 'jovie-queue-failure-hold/v1',
        state: 'success',
        creator: { login: 'jovie-bot[bot]', type: 'Bot' },
        description: 'class=transient-infrastructure;n=1;run=123;try=1',
        target_url: 'https://github.com/JovieInc/Jovie/actions/runs/123',
      },
    ],
  });
  assert.deepEqual(locked.mutations, []);
  assert.ok(
    locked.statusWrites.some(
      item => item.description === 'released:run=123;try=1'
    )
  );
  assert.ok(
    locked.notices.some(line =>
      /RELEASED unused retry reservation for #1@/.test(line)
    )
  );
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
    assert.deepEqual(result.mutations, [enqueue]);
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

test('JOV-18677: a root that changes after unlink is not enqueued', async () => {
  const effects = {};
  const result = await fixture({
    stackNumber: 42,
    effectSink: effects,
    readCurrentSnapshot: number => ({
      ...current(number),
      isDraft: effects.unstacks.length > 0,
    }),
  });
  assert.deepEqual(result.unstacks, [42]);
  assert.deepEqual(result.mutations, []);
});

test('JOV-17568: other refusals are reported, not retried', async () => {
  const other = await fixture({ mutationError: new Error('head changed') });
  assert.deepEqual(other.mutations, [enqueue]);
  assert.deepEqual(other.unstacks, []);
});

const park = 'Work.\n\n<!-- jovie-auto-ready: park -->\n';
const parkHeld = result =>
  assert.ok(
    result.receipts.some(
      row => row.decision === 'held' && row.reason === 'park-marker'
    )
  );

test('JOV-17568: a ready PR with the park marker stays out and keeps its link', async () => {
  for (const stackNumber of [undefined, 42]) {
    for (const eventName of ['workflow_dispatch', 'push']) {
      const result = await fixture({
        stackNumber,
        eventName,
        overrides: { 1: { body: park } },
      });
      assert.deepEqual(result.mutations, []);
      assert.deepEqual(result.unstacks, []);
      parkHeld(result);
    }
  }
});

test('JOV-17568: a park added between reads stops the next queue step', async () => {
  const beforeEnqueue = await fixture({ readPark: () => park });
  assert.deepEqual(beforeEnqueue.mutations, []);
  parkHeld(beforeEnqueue);

  const effects = {};
  const result = await fixture({
    stackNumber: 42,
    effectSink: effects,
    readCurrentSnapshot: number => ({
      ...current(number),
      body: effects.unstacks.length > 0 ? park : '',
    }),
  });
  assert.deepEqual(result.mutations, []);
  assert.equal(result.unstacks.length, 1);
  parkHeld(result);
});

test('JOV-17568: a queued priority PR with the park marker is never re-queued', async () => {
  const labels = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'compounding' }],
  };
  const result = await fixture({
    env: { COMPOUNDING_JUMP: 'true' },
    overrides: { 1: { labels, isInMergeQueue: true, body: park } },
    queueEntries: [
      {
        id: 'MQE_1',
        state: 'QUEUED',
        position: 2,
        enqueuedAt: '2026-12-01T00:00:00Z',
        pullRequest: { number: 1, labels: labels },
      },
    ],
  });
  assert.deepEqual(result.mutations, []);
});

test('JOV-17568: a PR whose park is removed enrolls normally', async () => {
  for (const body of ['Work.', '<!-- jovie-auto-ready: on-green -->']) {
    const result = await fixture({
      overrides: { 1: { body } },
      readPark: () => body,
    });
    assert.deepEqual(result.mutations, [enqueue]);
  }
});
