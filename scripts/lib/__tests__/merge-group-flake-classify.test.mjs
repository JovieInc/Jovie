import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyMergeGroupFailure,
  flakeShare,
  isProtectedTest,
  quarantineDeadline,
} from '../merge-group-flake-classify.mjs';

const SHA = 'a'.repeat(40);

test('same-SHA retry that goes green is a flake and quarantines', () => {
  const got = classifyMergeGroupFailure({
    headSha: SHA,
    conclusion: 'success',
    runAttempt: 2,
    attempt1Conclusion: 'failure',
    laterAttemptConclusion: 'success',
    failedSubjects: ['job:Unit Tests (9/14)'],
    testFile: 'apps/web/tests/unit/queue/example.test.ts',
  });
  assert.equal(got.kind, 'flake');
  assert.equal(got.action, 'quarantine');
  assert.equal(got.reason, 'same-sha-retry');
});

test('cross-run history of fail then pass on the same SHA is a flake', () => {
  const got = classifyMergeGroupFailure({
    headSha: SHA,
    conclusion: 'failure',
    failedSubjects: ['job:ci-fast (remaining shard 3/3)'],
    history: [
      {
        headSha: SHA,
        subject: 'job:ci-fast (remaining shard 3/3)',
        conclusion: 'failure',
      },
      {
        headSha: SHA,
        subject: 'job:ci-fast (remaining shard 3/3)',
        conclusion: 'success',
      },
    ],
  });
  assert.equal(got.kind, 'flake');
  assert.equal(got.crossRun, true);
  assert.equal(got.action, 'quarantine');
});

test('a failure with no retry and no passing history stays real', () => {
  const got = classifyMergeGroupFailure({
    headSha: SHA,
    conclusion: 'failure',
    failedSubjects: ['job:Database Certification (isolated Neon)'],
    history: [
      {
        headSha: SHA,
        subject: 'job:Database Certification (isolated Neon)',
        conclusion: 'failure',
      },
    ],
  });
  assert.equal(got.kind, 'real');
  assert.equal(got.action, 'keep-red');
});

test('checkout, login, payments, and security flakes are fixed, never quarantined', () => {
  for (const file of [
    'apps/web/tests/e2e/signup-no-dead-ends.spec.ts',
    'apps/web/tests/e2e/checkout-lock.spec.ts',
    'apps/web/tests/unit/auth/login.test.ts',
    'apps/web/tests/unit/billing/payments.test.ts',
    'apps/web/tests/unit/security/session.test.ts',
  ]) {
    assert.equal(isProtectedTest(file), true, file);
    const got = classifyMergeGroupFailure({
      headSha: SHA,
      conclusion: 'success',
      attempt1Conclusion: 'failure',
      laterAttemptConclusion: 'success',
      failedSubjects: [`job:${file}`],
      testFile: file,
    });
    assert.equal(got.kind, 'flake');
    assert.equal(got.protected, true);
    assert.equal(got.action, 'fix');
  }
});

test('flake share reports the flake portion of the failure rate', () => {
  const got = flakeShare({ success: 590, failure: 183, flakeFailures: 95 });
  assert.equal(got.decided, 773);
  assert.ok(Math.abs(got.failureRate - 183 / 773) < 1e-12);
  assert.ok(Math.abs(got.flakeShareOfFailures - 95 / 183) < 1e-12);
  assert.equal(
    quarantineDeadline(Date.parse('2026-12-30T00:00:00Z')),
    '2027-01-13'
  );
});
