import assert from 'node:assert/strict';
import { test } from 'node:test';
import { removeSmokeTakes, withCleanup } from './flow-teleprompter.mjs';

const ORIGIN = 'https://jov.test';
const reply = (status, body) => ({
  ok: () => status < 400,
  status: () => status,
  json: async () => body,
});

function fakeRequest({ list, deletes = {} }) {
  const deleted = [];
  return {
    deleted,
    get: async () => list,
    delete: async url => {
      const takeId = url.split('/').at(-1);
      deleted.push(takeId);
      return reply(deletes[takeId] ?? 200);
    },
  };
}

const takes = [
  { takeId: 'saved', title: 'Synthetic studio smoke' },
  { takeId: 'leftover', title: 'Synthetic studio smoke' },
  { takeId: 'other', title: 'Tour announcement' },
];

test('removes the saved take and leftovers, and nothing else', async () => {
  const request = fakeRequest({ list: reply(200, { takes }) });
  await removeSmokeTakes({ request, origin: ORIGIN, savedTakeId: 'saved' });
  assert.deepEqual(request.deleted, ['saved', 'leftover']);
});

test('removes a take whose save never answered', async () => {
  const request = fakeRequest({ list: reply(200, { takes }) });
  await removeSmokeTakes({ request, origin: ORIGIN });
  assert.deepEqual(request.deleted, ['saved', 'leftover']);
});

test('still removes the saved take when the list fails', async () => {
  const request = fakeRequest({ list: reply(500) });
  await assert.rejects(
    removeSmokeTakes({ request, origin: ORIGIN, savedTakeId: 'saved' }),
    /take list returned 500/u
  );
  assert.deepEqual(request.deleted, ['saved']);
});

test('still removes the saved take when the list request drops', async () => {
  const request = fakeRequest({ list: null });
  request.get = async () => {
    throw new Error('socket hang up');
  };
  await assert.rejects(
    removeSmokeTakes({ request, origin: ORIGIN, savedTakeId: 'saved' }),
    /socket hang up/u
  );
  assert.deepEqual(request.deleted, ['saved']);
});

test('tries every delete, and a take already gone is not a failure', async () => {
  const request = fakeRequest({
    list: reply(200, { takes }),
    deletes: { saved: 500, leftover: 404 },
  });
  await assert.rejects(
    removeSmokeTakes({ request, origin: ORIGIN, savedTakeId: 'saved' }),
    { message: 'take delete returned 500' }
  );
  assert.deepEqual(request.deleted, ['saved', 'leftover']);
});

test('cleans up after a failed check and reports the check', async () => {
  let cleaned = false;
  await assert.rejects(
    withCleanup(
      async () => {
        throw new Error('take does not play');
      },
      async () => {
        cleaned = true;
        throw new Error('take delete returned 500');
      }
    ),
    /take does not play/u
  );
  assert.equal(cleaned, true);
});

test('reports a failed cleanup when the check passed', async () => {
  await assert.rejects(
    withCleanup(
      async () => {},
      async () => {
        throw new Error('take delete returned 500');
      }
    ),
    /take delete returned 500/u
  );
});
