import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileScreenAuditFindings } from './screen-audit.mjs';

describe('screen audit filing', () => {
  it('waits for Linear and resumes at the rate-limited finding', async () => {
    const plans = ['first', 'limited', 'remaining'].map(fingerprint => ({
      fingerprint,
      title: fingerprint,
      description: 'screen audit finding',
      priority: 2,
    }));
    const attempts = [];
    const waits = [];
    let now = 10_000;
    await fileScreenAuditFindings(plans, {
      upsert: async ({ fingerprint }) => {
        attempts.push(fingerprint);
        if (attempts.length === 2) {
          return { ok: false, reason: 'linear_rate_limited', resetAt: 90_000 };
        }
        return { ok: true };
      },
      now: () => now,
      wait: async ms => {
        waits.push(ms);
        now += ms;
      },
    });
    assert.deepEqual(waits, [80_000]);
    assert.deepEqual(attempts, ['first', 'limited', 'limited', 'remaining']);
  });

  it('fails visibly when a filing error cannot be retried', async () => {
    const plans = ['first', 'next'].map(fingerprint => ({
      fingerprint,
      title: fingerprint,
      description: 'screen audit finding',
      priority: 2,
    }));
    for (const { reason, resetAt, expectedCalls } of [
      { reason: 'linear_rate_limited', resetAt: 90_000, expectedCalls: 2 },
      { reason: 'linear_rate_limited', resetAt: 400_000, expectedCalls: 1 },
      { reason: 'linear_update_403', expectedCalls: 1 },
    ]) {
      let calls = 0;
      let waits = 0;
      await assert.rejects(
        fileScreenAuditFindings(plans, {
          upsert: async ({ fingerprint }) => {
            assert.equal(fingerprint, 'first');
            calls++;
            return { ok: false, reason, resetAt };
          },
          now: () => 10_000,
          wait: async () => {
            waits++;
          },
        }),
        { message: `first: ${reason}` }
      );
      assert.equal(calls, expectedCalls);
      assert.equal(waits, expectedCalls - 1);
    }
  });
});
