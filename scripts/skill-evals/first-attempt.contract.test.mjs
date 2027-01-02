import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideFromResults } from './ab-blind.mjs';
import { firstAttemptSummary } from './first-attempt.mjs';

const stripe = { id: 'stripe', expect: [{ outcome: 'stripe-delivery' }] };
const copy = { id: 'copy', expect: [{ outcome: 'music-headline' }] };
const profile = { id: 'profile', expect: [{ outcome: 'profile-action' }] };
const text = { id: 'text', expect: [{ includes: 'test' }] };

test('first attempts count errors and missing results as misses', () => {
  const pass = { pass: true };
  const results = [
    { id: copy.id, attempt: 2, with: pass, without: pass },
    { id: copy.id, attempt: 1, with: { error: 'timeout' }, without: pass },
    { id: stripe.id, attempt: 1, with: pass },
    { id: text.id, attempt: 1, with: pass, without: pass },
  ];
  const tasks = [stripe, copy, profile, text];
  const { firstAttempt } = firstAttemptSummary(tasks, results);
  assert.equal(firstAttempt.eligible, 3);
  assert.deepEqual(firstAttempt.with, { passed: 1, rate: 1 / 3 });
  assert.deepEqual(firstAttempt.without, { passed: 1, rate: 1 / 3 });
  assert.equal(firstAttempt.byDomain.engineering.with.rate, 1);
  assert.equal(firstAttempt.byDomain.creative.with.rate, 0);
  assert.equal(firstAttempt.byDomain.creative.without.rate, 0.5);
  assert.deepEqual(firstAttemptSummary([text], results), {});
});

function blind(id, attempt, a, b) {
  return {
    id,
    attempt,
    mapping: { armOne: 'B', armTwo: 'A' },
    arms: { armOne: { pass: b }, armTwo: { pass: a } },
  };
}

test('blind A/B rejects a first loss despite retries and other wins', () => {
  const decision = decideFromResults({
    tasks: [stripe, copy, text],
    results: [
      blind(stripe.id, 1, true, false),
      blind(stripe.id, 2, false, true),
      blind(copy.id, 1, false, true),
      blind(text.id, 1, false, true),
    ],
  });
  assert.ok(decision.summary.lift > decision.summary.noiseBand);
  assert.equal(decision.summary.firstAttempt.byDomain.engineering.A.rate, 1);
  assert.equal(decision.summary.firstAttempt.byDomain.engineering.B.rate, 0);
  assert.equal(decision.verdict, 'reject-regression');
  assert.equal(decision.regressions[0].id, stripe.id);
});

test('blind A/B protects aggregate outcomes when first attempts tie', () => {
  const { verdict, regressions } = decideFromResults({
    tasks: [profile, text],
    results: [
      blind(profile.id, 1, true, true),
      blind(profile.id, 2, true, false),
      blind(text.id, 1, false, true),
    ],
  });
  assert.equal(verdict, 'reject-regression');
  assert.equal(regressions[0].id, profile.id);
});
