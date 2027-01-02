import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCapyCreditStallFailure,
  CAPY_CREDIT_STALL_FINGERPRINT,
} from '../lib/factory-failure-event.mjs';
import {
  assessCapyCloudCredits,
  cloudCreditsExhausted,
  creditGateFromProbe,
  creditPauseFailure,
  evaluateCreditProbe,
  parseUsageBalance,
  probeCapyCloudCredits,
} from './dispatch-credit-gate.mts';

test('parseUsageBalance detects exhausted dollar and machine-minute pools', () => {
  assert.equal(
    cloudCreditsExhausted(
      parseUsageBalance({
        unlimited: false,
        remainingDollars: 0,
        grantedDollars: 12,
        included: [],
      })
    ),
    true
  );
  assert.equal(
    cloudCreditsExhausted(
      parseUsageBalance({
        unlimited: false,
        remainingDollars: 1,
        grantedDollars: 12,
        included: [
          {
            feature: 'machine_minutes',
            granted: 100,
            used: 100,
            remaining: 0,
            unit: 'minutes',
            resetsAt: null,
          },
        ],
      })
    ),
    false
  );
  assert.equal(
    cloudCreditsExhausted(
      parseUsageBalance({
        unlimited: false,
        remainingDollars: null,
        grantedDollars: null,
        included: [
          {
            feature: 'machine_minutes',
            granted: 60,
            remaining: 0,
            used: 60,
            unit: 'minutes',
            resetsAt: null,
          },
        ],
      })
    ),
    true
  );
});

test('evaluateCreditProbe maps HTTP 402 and healthy balance', () => {
  assert.deepEqual(evaluateCreditProbe({ status: 402, body: null }), {
    state: 'exhausted',
    reason: 'Capy usage balance returned HTTP 402 (payment required)',
  });
  const ok = evaluateCreditProbe({
    status: 200,
    body: {
      unlimited: false,
      remainingDollars: 4,
      grantedDollars: 10,
      included: [],
    },
  });
  assert.equal(ok.state, 'ok');
});

test('creditGateFromProbe blocks only on confirmed exhaustion', () => {
  assert.equal(
    creditGateFromProbe({ state: 'unchecked', reason: 'missing_api_key' })
      .blockDelegation,
    false
  );
  assert.equal(
    creditGateFromProbe({
      state: 'probe_failed',
      reason: 'timeout',
    }).blockDelegation,
    false
  );
  assert.equal(
    creditGateFromProbe({
      state: 'exhausted',
      reason: 'no credits',
    }).blockDelegation,
    true
  );
});

test('probeCapyCloudCredits calls the balance endpoint with bearer auth', async () => {
  let seenUrl = '';
  const probe = await probeCapyCloudCredits({
    apiKey: 'secret-key',
    fetchImpl: async (url, init) => {
      seenUrl = String(url);
      assert.match(
        String((init?.headers as Record<string, string>)?.authorization ?? ''),
        /^Bearer /
      );
      return Response.json({
        unlimited: false,
        remainingDollars: -1,
        grantedDollars: 5,
        included: [],
      });
    },
  });
  assert.match(seenUrl, /\/usage\/balance$/);
  assert.equal(probe.state, 'exhausted');
});

test('creditPauseFailure maps Billing.OutOfCredits and credits ask', () => {
  assert.deepEqual(
    creditPauseFailure({
      ask: {
        kind: 'credits',
        text: 'Add credits or pick a plan to resume',
      },
    }),
    {
      code: 'Billing.OutOfCredits',
      message: 'Add credits or pick a plan to resume',
    }
  );
  assert.deepEqual(
    creditPauseFailure({
      failure: {
        code: 'Billing.OutOfCredits',
        message: 'Your organization is out of credits',
      },
    }),
    {
      code: 'Billing.OutOfCredits',
      message: 'Your organization is out of credits',
    }
  );
});

test('assessCapyCloudCredits degrades when CAPY_API_KEY is missing', async () => {
  const gate = await assessCapyCloudCredits({ apiKey: '' });
  assert.equal(gate.blockDelegation, false);
  assert.equal(gate.probe.state, 'unchecked');
  assert.match(gate.warn ?? '', /CAPY_API_KEY/);
});

test('buildCapyCreditStallFailure uses stable factory fingerprint', () => {
  const event = buildCapyCreditStallFailure({
    link: 'https://example.test/run',
    detail: 'exhausted',
  });
  assert.equal(event.fingerprint, CAPY_CREDIT_STALL_FINGERPRINT);
  assert.equal(event.severity, 'P0');
  assert.equal(event.needsTim, true);
});
