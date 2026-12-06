// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeTakes } from './teleprompter-usage.mjs';

const P = 'jovie/teleprompter/takes/';
const NOW = Date.parse('2026-11-28T00:00:00Z');
const ago = days => new Date(NOW - days * 86_400_000).toISOString();

test('counts videos per owner and ignores sidecars', () => {
  const summary = summarizeTakes(
    [
      { pathname: `${P}u1/a.webm`, uploadedAt: ago(1) },
      { pathname: `${P}u1/a.json`, uploadedAt: ago(0) },
      { pathname: `${P}u1/b.webm`, uploadedAt: ago(10) },
      { pathname: `${P}u2/c.mp4`, uploadedAt: ago(40) },
    ],
    NOW
  );
  assert.deepEqual(summary, {
    owners: 2,
    ownersWithRepeatTakes: 1,
    takes: 3,
    takesLast7Days: 1,
    takesLast30Days: 2,
    ownersLast7Days: 1,
    ownersLast30Days: 1,
    lastTakeAt: ago(1),
  });
});

test('reports an empty store as zero use', () => {
  assert.equal(summarizeTakes([], NOW).owners, 0);
  assert.equal(summarizeTakes([], NOW).lastTakeAt, null);
});
