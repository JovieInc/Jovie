import { createHash } from 'node:crypto';
import {
  WRITING_QUALITY_CALIBRATION,
  WRITING_QUALITY_RUBRICS,
} from './jev-writing-quality.mjs';
import {
  writingEvidenceDigest as hash,
  WRITING_EVIDENCE_SCHEMA,
} from './jev-writing-readiness.mjs';
import { readWritingSurfacesRegistry } from './writing-surfaces.mjs';

export const NOW = 10_000;
const window = { issuedAt: 1_000, expiresAt: 20_000 };
export const sha = value => hash(value);
const surface = readWritingSurfacesRegistry().surfaces.find(
  s => s.id === 'chat-persona'
);

// Explicitly synthetic owner projections. No live quality/authority evidence.
export function fixture() {
  const target = {
    sourceSha: 'a'.repeat(40),
    surfaceId: surface.id,
    policyVersion: surface.policyVersion,
    implementationSha256: sha('writer + controller'),
    artifactSha256: sha('pilot artifact'),
    evidenceSha256: sha('evidence'),
    rubricSha256: hash(WRITING_QUALITY_RUBRICS),
    corpusSha256: sha('corpus'),
    labelsSha256: sha('labels'),
    resolvedModel: 'synthetic/jev-resolved-version',
    writerModel: 'synthetic/writer-resolved-version',
    audience: surface.audience,
    destination: 'fixture:buffered-onboarding',
    artifactKind: 'generated-message',
    templateChanges: [],
  };
  const envelope = (kind, issue, receiptId) => ({
    kind,
    issue,
    receiptId,
    ...window,
    ownerRef: 'fixture:trusted-owner',
    targetDigest: hash(target),
  });
  const calibration = {
    ...envelope('calibration', 'JOV-6476', 'calibration-1'),
    status: 'calibrated',
    version: 'fixture-calibration-v1',
    decision: 'eligible-for-bounded-canary',
    minConfidence: /** @type {Record<string, number>} */ ({
      ...WRITING_QUALITY_CALIBRATION.minConfidence,
    }),
    heldout: {
      humanLabelsApprovalRef: 'fixture:source-owner-labels',
      labelProvenance: 'human-adjudicated',
      tuningDocumentIds: ['doc-tuning'],
      holdoutDocumentIds: ['doc-holdout'],
      excludedFromWriterPrompts: true,
      digest: sha('holdout'),
      predeclaredLimitsDigest: sha('limits'),
      limitsDeclaredAt: 100,
      openedAt: 500,
    },
  };
  const pilotReceipts = [
    {
      ...envelope('pilot-receipt', 'JOV-3722', 'pilot-1'),
      status: 'reviewed',
      execution: 'gateway',
      calibrationDigest: hash(calibration),
      calibrationVersion: calibration.version,
    },
  ];
  const report = {
    ...envelope('quality-report', 'JOV-8414', 'report-1'),
    status: 'eligible-for-bounded-canary',
    execution: 'gateway',
    calibrationDigest: hash(calibration),
    pilotReceiptDigests: pilotReceipts.map(hash),
    heldoutDigest: calibration.heldout.digest,
    predeclaredLimitsDigest: calibration.heldout.predeclaredLimitsDigest,
    heldoutCount: 200,
    comparisonPassed: true,
    criticalFixturesPassed: true,
    protectedMetricsPassed: true,
  };
  const approval = {
    ...window,
    status: 'approved',
    targetDigest: hash(target),
    receiptRef: 'fixture:approval',
  };
  const admission = {
    ...envelope('canary-admission', 'JOV-6414', 'admission-1'),
    status: 'admitted',
    authorityRef: 'fixture:existing-admission-owner',
    reportDigest: hash(report),
    calibrationDigest: hash(calibration),
    pilotReceiptDigests: pilotReceipts.map(hash),
    fundingApproval: { ...approval },
    privacyApproval: { ...approval },
    allowance: {
      cohortIds: ['fixture-cohort'],
      maxCohortSize: 10,
      usedCohortSize: 0,
      maxCalls: 5,
      usedCalls: 0,
      maxSpendUsd: 1,
      spentUsd: 0,
      nextCallUpperBoundUsd: 0.01,
    },
    monitoring: { ...window, receiptRef: 'fixture:monitor', status: 'healthy' },
    rollback: {
      ...window,
      receiptRef: 'fixture:rollback',
      targetRef: 'fixture:certified-incumbent',
      certified: true,
      eligible: true,
    },
    killSwitch: {
      ...window,
      receiptRef: 'fixture:kill-switch',
      tested: true,
      active: false,
    },
    protectedMetricRegression: false,
    cancelled: false,
  };
  return {
    schema: WRITING_EVIDENCE_SCHEMA,
    target,
    calibration,
    pilotReceipts,
    report,
    admission,
    hostedCi: {
      ...window,
      status: 'passed',
      sourceSha: target.sourceSha,
      receiptRef: 'fixture:hosted-ci',
    },
  };
}

// Rebind downstream identities after changing source-owner evidence. This tests
// policy checks independently of accidental stale hash failures.
export function rebind(input) {
  const targetDigest = hash(input.target);
  for (const record of [
    input.calibration,
    input.report,
    input.admission,
    ...input.pilotReceipts,
  ])
    record.targetDigest = targetDigest;
  input.admission.fundingApproval.targetDigest = targetDigest;
  input.admission.privacyApproval.targetDigest = targetDigest;
  const calibrationDigest = hash(input.calibration);
  input.pilotReceipts.forEach(receipt => {
    receipt.calibrationDigest = calibrationDigest;
  });
  input.report.calibrationDigest = calibrationDigest;
  input.report.pilotReceiptDigests = input.pilotReceipts.map(hash);
  input.admission.calibrationDigest = calibrationDigest;
  input.admission.pilotReceiptDigests = input.pilotReceipts.map(hash);
  input.admission.reportDigest = hash(input.report);
  return input;
}

/** @type {Array<[string, (value: ReturnType<typeof fixture>['calibration']) => void]>} */
export const calibrationDenials = [
  [
    'missing axis',
    c => {
      delete c.minConfidence['claim-support'];
    },
  ],
  [
    'nonfinite confidence',
    c => {
      c.minConfidence['voice-fit'] = Number.NaN;
    },
  ],
  [
    'nonhuman labels',
    c => {
      c.heldout.labelProvenance = 'model-generated';
    },
  ],
  [
    'missing owner approval',
    c => {
      delete c.heldout.humanLabelsApprovalRef;
    },
  ],
  [
    'document leakage',
    c => {
      c.heldout.holdoutDocumentIds = ['doc-tuning'];
    },
  ],
  [
    'prompt leakage',
    c => {
      c.heldout.excludedFromWriterPrompts = false;
    },
  ],
  [
    'posthoc limits',
    c => {
      c.heldout.limitsDeclaredAt = c.heldout.openedAt;
    },
  ],
  [
    'inconclusive surface',
    c => {
      c.decision = 'inconclusive';
    },
  ],
];

/** @type {Array<[string, (value: ReturnType<typeof fixture>['report']) => void]>} */
export const reportDenials = [
  [
    'empty sample',
    r => {
      r.heldoutCount = 0;
    },
  ],
  [
    'fixture-only execution',
    r => {
      r.execution = 'fixture';
    },
  ],
  [
    'no comparison gain',
    r => {
      r.comparisonPassed = false;
    },
  ],
  [
    'false claim fixture failed',
    r => {
      r.criticalFixturesPassed = false;
    },
  ],
  [
    'protected regression',
    r => {
      r.protectedMetricsPassed = false;
    },
  ],
  [
    'wrong holdout',
    r => {
      r.heldoutDigest = sha('different');
    },
  ],
  [
    'wrong limits',
    r => {
      r.predeclaredLimitsDigest = sha('different');
    },
  ],
  [
    'inconclusive report',
    r => {
      r.status = 'inconclusive';
    },
  ],
];

/** @type {Array<[string, (value: ReturnType<typeof fixture>['admission']) => void, string]>} */
export const admissionDenials = [
  [
    'funding missing',
    a => {
      delete a.fundingApproval;
    },
    'funding-or-privacy-approval-missing',
  ],
  [
    'privacy expired',
    a => {
      a.privacyApproval.expiresAt = NOW;
    },
    'funding-or-privacy-approval-missing',
  ],
  [
    'privacy rejected',
    a => {
      a.privacyApproval.status = 'rejected';
    },
    'funding-or-privacy-approval-missing',
  ],
  [
    'funding scope changed',
    a => {
      a.fundingApproval.targetDigest = sha('other');
    },
    'funding-or-privacy-approval-missing',
  ],
  [
    'cohort full',
    a => {
      a.allowance.usedCohortSize = a.allowance.maxCohortSize;
    },
    'allowance-missing-invalid-or-exhausted',
  ],
  [
    'calls exhausted',
    a => {
      a.allowance.usedCalls = a.allowance.maxCalls;
    },
    'allowance-missing-invalid-or-exhausted',
  ],
  [
    'spend exhausted',
    a => {
      a.allowance.spentUsd = a.allowance.maxSpendUsd;
    },
    'allowance-missing-invalid-or-exhausted',
  ],
  [
    'unknown cost',
    a => {
      delete a.allowance.nextCallUpperBoundUsd;
    },
    'allowance-missing-invalid-or-exhausted',
  ],
  [
    'duplicate cohort',
    a => {
      a.allowance.cohortIds.push('fixture-cohort');
    },
    'allowance-missing-invalid-or-exhausted',
  ],
  [
    'negative usage',
    a => {
      a.allowance.usedCalls = -1;
    },
    'allowance-missing-invalid-or-exhausted',
  ],
  [
    'over budget next call',
    a => {
      a.allowance.nextCallUpperBoundUsd = 2;
    },
    'allowance-missing-invalid-or-exhausted',
  ],
  [
    'monitor missing',
    a => {
      delete a.monitoring;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
  [
    'monitor stale',
    a => {
      a.monitoring.expiresAt = NOW;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
  [
    'rollback ineligible',
    a => {
      a.rollback.eligible = false;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
  [
    'rollback uncertified',
    a => {
      a.rollback.certified = false;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
  [
    'kill switch active',
    a => {
      a.killSwitch.active = true;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
  [
    'kill switch untested',
    a => {
      a.killSwitch.tested = false;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
  [
    'protected regression',
    a => {
      a.protectedMetricRegression = true;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
  [
    'cancelled',
    a => {
      a.cancelled = true;
    },
    'monitoring-rollback-or-kill-switch-denied',
  ],
];

export function templateFixture() {
  const input = fixture();
  input.target.artifactKind = 'onboarding-template';
  input.target.templateChanges = [
    {
      stepId: 'welcome',
      lineKey: 'greeting',
      promotionReceiptId: 'protected-1',
      textSha256: createHash('sha256').update('Welcome.').digest('hex'),
    },
  ];
  rebind(input);
  const receipt = {
    schema: 'jovie-onboarding-script-promotion/v1',
    receiptId: 'protected-1',
    issuedAt: new Date(1_000).toISOString(),
    evidence: {
      evalCheck: {
        checkName: 'ci-promptfoo-evals',
        conclusion: 'success',
        runId: 'protected-run',
        headSha: input.target.sourceSha,
      },
      cohort: {
        metric: 'trialing_mrr_retained',
        impressions: 100,
        conversions: 3,
        holdoutRegressed: false,
      },
    },
    changes: [
      {
        lineKey: 'greeting',
        stepId: 'welcome',
        action: 'promote',
        status: 'active',
        weight: 1,
        previous: { status: 'candidate', weight: 0 },
        text: 'Welcome.',
      },
    ],
  };
  return { input, receipt };
}
