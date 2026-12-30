import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAdvisoryCloses } from './security-advisory-closes.mjs';

const closeGroup = fingerprint => ({
  fingerprint,
  fixedAt: '2026-10-25T00:00:00Z',
});

test('runAdvisoryCloses treats canceled issues like completed (JOV-18284)', async () => {
  const fp = 'secadv-ghsa-cccc-dddd-eeee-canceled';
  const r = await runAdvisoryCloses({
    closes: [closeGroup(fp)],
    candidates: [
      {
        id: 'i1',
        identifier: 'JOV-1',
        url: 'https://linear.app/jovie/issue/JOV-1',
        title: `[${fp}] HIGH pkg`,
        state: { id: 'c1', name: 'Canceled', type: 'canceled' },
        labels: { nodes: [] },
      },
    ],
    close: async () => assert.fail('canceled groups must not call Linear'),
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.actions, []);
  assert.deepEqual(r.skipped, [
    { fingerprint: fp, op: 'close', ok: true, action: 'already_canceled' },
  ]);
});
