// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WRITING_QUALITY_CALIBRATION } from './jev-writing-quality.mjs';
import {
  evaluateWritingReadiness,
  writingEvidenceDigest as hash,
  WRITING_EVIDENCE_SCHEMA,
} from './jev-writing-readiness.mjs';
import {
  admissionDenials,
  calibrationDenials,
  fixture,
  NOW,
  rebind,
  reportDenials,
  sha,
  templateFixture,
} from './jev-writing-readiness.test-support.mjs';

test('missing evidence retains observation without claiming runtime proof', () => {
  const result = evaluateWritingReadiness({});
  assert.equal(result.disposition, 'denied');
  assert.equal(result.mode, 'observation');
  assert.equal(result.enforcementEnabled, false);
  assert.equal(result.trafficEnabled, false);
  assert.equal(result.sendAuthorized, false);
  assert.equal(result.proof.deployedBuild.status, 'absent');
  assert.equal(result.proof.observedRuntime.status, 'absent');
  assert.equal(result.handoff, null);
});

const evaluate = (input, options = {}) =>
  evaluateWritingReadiness(input, { now: NOW, ...options });
function denied(input, reason, options) {
  const result = evaluate(input, options);
  assert.equal(result.disposition, 'denied');
  assert.ok(result.reasons.includes(reason), JSON.stringify(result.reasons));
  assert.equal(result.mode, 'observation');
  assert.equal(result.handoff, null);
  assert.equal(
    result.enforcementEnabled || result.trafficEnabled || result.sendAuthorized,
    false
  );
  return result;
}
test('exact calibrated evidence produces only an immutable bounded-owner handoff', () => {
  const input = fixture();
  const before = structuredClone(input);
  const result = evaluate(input);
  assert.equal(result.disposition, 'promotion-candidate');
  assert.deepEqual(result.reasons, []);
  assert.equal(result.handoff.promotionOwnerIssue, 'JOV-6414');
  assert.equal(result.handoff.deliveryBoundaryIssue, 'JOV-3723');
  assert.equal(result.handoff.requiresDispatchRevalidation, true);
  assert.equal(result.handoff.reportDigest, hash(input.report));
  assert.deepEqual(
    result.handoff.pilotReceiptDigests,
    input.pilotReceipts.map(hash)
  );
  assert.equal(result.evidence.calibration.receiptId, 'calibration-1');
  assert.equal(result.handoff.expiresAt, 20_000);
  assert.equal(result.mode, 'observation');
  assert.equal(
    result.enforcementEnabled || result.trafficEnabled || result.sendAuthorized,
    false
  );
  assert.equal(result.proof.localPreparation.status, 'prepared');
  assert.equal(result.proof.hostedCi.status, 'passed');
  assert.equal(result.proof.deployedBuild.status, 'absent');
  assert.equal(result.proof.observedRuntime.status, 'absent');
  assert.deepEqual(input, before);
  assert.throws(() => {
    result.handoff.targetDigest = 'changed';
  }, TypeError);
  assert.deepEqual(evaluate(input), result); // Repeated evaluation consumes no allowance.
});

for (const [key, reason] of [
  ['calibration', 'calibration-missing-stale-or-uncalibrated'],
  ['report', 'quality-report-missing-stale-or-inconclusive'],
  ['pilotReceipts', 'pilot-receipts-missing-stale-or-mismatched'],
  ['admission', 'existing-canary-admission-missing-stale-or-mismatched'],
  ['hostedCi', 'exact-head-hosted-ci-absent'],
])
  test(`missing ${key} cannot propose promotion`, () => {
    const input = fixture();
    delete input[key];
    denied(input, reason);
  });

for (const key of ['calibration', 'report', 'admission', 'hostedCi']) {
  for (const timing of ['expired', 'future', 'malformed'])
    test(`${timing} ${key} stays denied`, () => {
      const input = fixture();
      if (timing === 'expired') input[key].expiresAt = NOW;
      if (timing === 'future') input[key].issuedAt = NOW + 1;
      if (timing === 'malformed') input[key].issuedAt = 'yesterday';
      assert.equal(evaluate(input).disposition, 'denied');
    });
}
for (const field of [
  'surfaceId',
  'resolvedModel',
  'writerModel',
  'rubricSha256',
  'policyVersion',
  'sourceSha',
  'implementationSha256',
  'corpusSha256',
  'labelsSha256',
  'artifactSha256',
  'evidenceSha256',
  'audience',
  'destination',
]) {
  test(`a changed ${field} invalidates exact evidence`, () => {
    const input = fixture();
    input.target[field] = field.endsWith('Sha256')
      ? sha('changed')
      : `${input.target[field]}-changed`;
    assert.equal(evaluate(input).disposition, 'denied');
  });
}

test('wrong-surface calibration fails even when its own artifact is otherwise valid', () => {
  const input = fixture();
  input.calibration.targetDigest = sha('other surface');
  denied(input, 'calibration-missing-stale-or-uncalibrated');
});
test('the provisional JOV-3721 floors never qualify as calibration', () => {
  const input = fixture();
  Object.assign(input.calibration, WRITING_QUALITY_CALIBRATION);
  rebind(input);
  denied(input, 'calibration-missing-stale-or-uncalibrated');
});
for (const [name, mutate] of calibrationDenials)
  test(`${name} cannot be hidden by fresh hashes`, () => {
    const input = fixture();
    mutate(input.calibration);
    rebind(input);
    denied(input, 'calibration-missing-stale-or-uncalibrated');
  });
for (const [name, mutate] of reportDenials)
  test(`${name} retains observation despite an admission projection`, () => {
    const input = fixture();
    mutate(input.report);
    rebind(input);
    denied(input, 'quality-report-missing-stale-or-inconclusive');
  });

test('exact pilot receipt content, IDs and report identities must match', () => {
  for (const change of [
    i => {
      i.pilotReceipts[0].receiptId = 'other';
    },
    i => {
      i.pilotReceipts[0].expiresAt = NOW;
    },
    i => {
      i.pilotReceipts[0].calibrationVersion = 'provisional-2026-09-26';
    },
    i => {
      i.pilotReceipts.push(i.pilotReceipts[0]);
    },
    i => {
      i.pilotReceipts[0].status = 'issue-created';
    },
    i => {
      i.report.receiptId = 'different-report';
    },
    i => {
      i.admission.pilotReceiptDigests = [sha('other')];
    },
  ]) {
    const input = fixture();
    change(input);
    assert.equal(evaluate(input).disposition, 'denied');
  }
});

for (const [name, mutate, reason] of admissionDenials)
  test(`${name} denies the candidate`, () => {
    const input = fixture();
    mutate(input.admission);
    denied(input, reason);
  });

test('an approved zero-cost allowance remains bounded by calls', () => {
  const input = fixture();
  Object.assign(input.admission.allowance, {
    maxSpendUsd: 0,
    nextCallUpperBoundUsd: 0,
  });
  assert.equal(evaluate(input).disposition, 'promotion-candidate');
  input.admission.allowance.usedCalls = 5;
  denied(input, 'allowance-missing-invalid-or-exhausted');
});
test('shorter operational evidence expiry bounds the handoff', () => {
  const input = fixture();
  input.admission.rollback.expiresAt = NOW + 1;
  assert.equal(evaluate(input).handoff.expiresAt, NOW + 1);
  denied(input, 'monitoring-rollback-or-kill-switch-denied', { now: NOW + 1 });
});

test('local preparation and supplied runtime claims cannot substitute for hosted CI or runtime proof', () => {
  const input = fixture();
  input.hostedCi.sourceSha = 'b'.repeat(40);
  input.deployedBuild = { status: 'verified' };
  input.observedRuntime = { status: 'passed' };
  const result = denied(input, 'exact-head-hosted-ci-absent');
  assert.equal(result.proof.hostedCi.status, 'absent');
  assert.equal(result.proof.deployedBuild.status, 'absent');
  assert.equal(result.proof.observedRuntime.status, 'absent');
});

test('template candidates require the existing protected replay and cohort gate', () => {
  const { input, receipt } = templateFixture();
  assert.equal(
    evaluate(input, { onboardingReceipts: () => [receipt] }).disposition,
    'promotion-candidate'
  );
  for (const mutate of [
    r => {
      r.evidence.evalCheck.checkName = 'generated-approval';
    },
    r => {
      r.evidence.evalCheck.conclusion = 'failure';
    },
    r => {
      r.evidence.evalCheck.headSha = 'b'.repeat(40);
    },
    r => {
      delete r.evidence.evalCheck.runId;
    },
    r => {
      r.evidence.cohort.holdoutRegressed = true;
    },
    r => {
      delete r.evidence.cohort.holdoutRegressed;
    },
    r => {
      r.evidence.cohort.conversions = r.evidence.cohort.impressions + 1;
    },
    r => {
      r.evidence.cohort.conversions = -1;
    },
    r => {
      r.changes[0].text = 'Changed after approval';
    },
    r => {
      r.receiptId = 'other-receipt';
    },
  ]) {
    const changed = structuredClone(receipt);
    mutate(changed);
    denied(input, 'protected-template-promotion-denied', {
      onboardingReceipts: () => [changed],
    });
  }
  denied(input, 'protected-template-promotion-denied'); // Real protected source has no receipts.
  denied(input, 'protected-template-promotion-denied', {
    onboardingReceipts: () => {
      throw new Error('unreadable');
    },
  });
  denied(input, 'protected-template-promotion-denied', {
    onboardingReceipts: () => null,
  });
});
test('a protected rollback invalidates an earlier passing template promotion', () => {
  const { input, receipt } = templateFixture();
  const rollback = {
    schema: 'jovie-onboarding-script-rollback/v1',
    receiptId: 'rollback',
    rollsBack: receipt.receiptId,
    changes: [
      { ...receipt.changes[0], action: 'restore', status: 'candidate' },
    ],
  };
  denied(input, 'protected-template-promotion-denied', {
    onboardingReceipts: () => [receipt, rollback],
  });
});
test('onboarding templates cannot omit their protected changes', () => {
  const { input } = templateFixture();
  input.target.templateChanges = [];
  rebind(input);
  denied(input, 'invalid-target');
});
test('malformed and non-object evidence stays typed denied', () => {
  for (const value of [
    null,
    [],
    'approved',
    { target: null },
    { schema: WRITING_EVIDENCE_SCHEMA },
  ])
    assert.equal(evaluate(value).disposition, 'denied');
  const input = fixture();
  input.calibration.minConfidence = null;
  denied(input, 'calibration-missing-stale-or-uncalibrated');
});
test('CLI without a manifest reports denied rather than inventing readiness', () => {
  const cli = fileURLToPath(
    new URL('./jev-writing-readiness.mjs', import.meta.url)
  );
  const result = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(JSON.parse(result.stdout).disposition, 'denied');
});
