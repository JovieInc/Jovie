import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countActiveMergeGroupRuns,
  evaluateMergeQueueRunnerYield,
  shouldDeferFleetWork,
} from '../merge-queue-runner-yield.mjs';

test('shouldDeferFleetWork defers when merge_group runs are active', () => {
  assert.equal(shouldDeferFleetWork({ mergeGroupRuns: 2 }).defer, true);
  assert.equal(shouldDeferFleetWork({ mergeGroupRuns: 0 }).defer, false);
  assert.equal(
    shouldDeferFleetWork({ disabled: true, mergeGroupRuns: 9 }).defer,
    false
  );
});

test('countActiveMergeGroupRuns sums queued and in_progress totals', async () => {
  const calls = [];
  const fetchImpl = /** @type {typeof fetch} */ (
    async url => {
      calls.push(url);
      const status = url.includes('status=queued') ? 11 : 3;
      return {
        status: 200,
        ok: true,
        async json() {
          return { total_count: status };
        },
      };
    }
  );
  const result = await countActiveMergeGroupRuns({
    repo: 'JovieInc/Jovie',
    token: 't',
    fetchImpl,
    apiUrl: 'https://api.example.com',
  });
  assert.equal(result.ok, true);
  assert.equal(result.count, 14);
  assert.equal(calls.length, 2);
});

test('evaluateMergeQueueRunnerYield fails open when the API is unreadable', async () => {
  const result = await evaluateMergeQueueRunnerYield({
    repo: 'JovieInc/Jovie',
    token: 't',
    apiUrl: 'https://api.example.com',
    fetchImpl: /** @type {typeof fetch} */ (
      async () => ({
        ok: false,
        status: 503,
      })
    ),
  });
  assert.equal(result.defer, false);
  assert.equal(result.unreadable, true);
});
