import assert from 'node:assert/strict';
import test from 'node:test';
import { installAccountCapture } from '../../../.github/scripts/pr-visual-capture-account.mjs';

const origin = 'http://127.0.0.1:3100';
const accountRoute = '/app/settings/account';

test('Account capture fixtures only same-origin session-list reads', async () => {
  const handlers = [];
  const page = { route: async (...args) => handlers.push(args) };
  await installAccountCapture(page, '/app/tasks', origin);
  assert.deepEqual(handlers, []);

  await installAccountCapture(page, accountRoute, origin);
  assert.equal(handlers.length, 1);
  const [[matches, handler]] = handlers;
  assert.equal(matches(new URL('/api/auth/list-sessions', origin)), true);
  assert.equal(matches(new URL('/api/auth/get-session', origin)), false);
  assert.equal(matches(new URL('/api/auth/revoke-session', origin)), false);
  assert.equal(
    matches(new URL('https://other.test/api/auth/list-sessions')),
    false
  );

  const fulfilled = [];
  const fallback = [];
  for (const method of ['GET', 'POST']) {
    await handler({
      request: () => ({ method: () => method }),
      fulfill: async response => fulfilled.push(response.json),
      fallback: async () => fallback.push(method),
    });
  }
  assert.deepEqual(fallback, ['POST']);
  assert.equal(fulfilled.length, 1);
  assert.equal(fulfilled[0][0].id, 'capture-account-session');
});
