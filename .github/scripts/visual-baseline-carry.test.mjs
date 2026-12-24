import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adoptCommand,
  failureBody,
  upsertComment,
} from './visual-baseline-carry.mjs';

const run = { repository: 'JovieInc/Jovie', runId: '42', attempt: '1' };

test('failure body names the exact adopt command for the run', () => {
  assert.equal(adoptCommand('42'), 'node scripts/visual-baseline-adopt.mjs 42');
  assert.equal(
    adoptCommand('42', '3'),
    'node scripts/visual-baseline-adopt.mjs 42 --attempt 3'
  );
  const body = failureBody({ ...run, attempt: '2' });
  assert.match(body, /visual-baseline-adopt\.mjs 42 --attempt 2/);
  assert.match(body, /merge queue/);
});

function fakeApi(comments) {
  const calls = [];
  const request = async (path, opts = {}) => {
    calls.push({ path, method: opts.method ?? 'GET', body: opts.body?.body });
    return opts.method ? {} : comments;
  };
  return { calls, request };
}

test('posts once on failure, then edits the same comment', async () => {
  const fresh = fakeApi([]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: true,
      run,
      request: fresh.request,
    }),
    'posted'
  );
  assert.equal(fresh.calls.at(-1).method, 'POST');
  const again = fakeApi([
    { id: 9, body: '<!-- visual-baseline-carry -->\nold' },
  ]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: true,
      run,
      request: again.request,
    }),
    'updated'
  );
  assert.equal(
    again.calls.at(-1).path,
    '/repos/JovieInc/Jovie/issues/comments/9'
  );
});

test('a pass resolves an earlier comment and stays silent otherwise', async () => {
  const quiet = fakeApi([{ id: 1, body: 'unrelated' }]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: false,
      run,
      request: quiet.request,
    }),
    'none'
  );
  assert.equal(quiet.calls.length, 1);
  const earlier = fakeApi([
    { id: 2, body: '<!-- visual-baseline-carry -->\nx' },
  ]);
  assert.equal(
    await upsertComment({
      repository: run.repository,
      pr: 7,
      failed: false,
      run,
      request: earlier.request,
    }),
    'updated'
  );
  assert.match(earlier.calls.at(-1).body, /matches/);
});
