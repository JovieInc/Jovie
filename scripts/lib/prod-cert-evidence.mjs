/** Release evidence retains the environment and build that actually ran it. */
import { CONE_CASE_PRODUCERS, CONE_CASES } from './prod-cone-cases.mjs';

/**
 * @typedef {{ environment: 'production' | 'preview' | 'local', appSha: string, harnessSha: string, deploymentId: string | null, origin: string }} CertEvidence
 * @typedef {{ appSha: string, deploymentId?: string | null, carriedFrom?: string | null }} EvidenceTarget
 */
const SHA = /^[0-9a-f]{40}$/u;
const PREVIEW_BROWSER_CHECKS = new Set([
  'new-user-email-otp',
  'claimed-profile-owned',
  'start-chat-first-reply',
  'golden-path-preview-has-release',
  'fresh-user-onboarding-first-value',
  'fresh-user-checkout-entry',
  'checkout-entry-renders',
  'checkout-controls-reset-readback',
  'profile-edit-save-readback',
  'profile-links-save-readback',
]);

/** @param {unknown} value @returns {value is CertEvidence} */
export function isCertEvidence(value) {
  if (!value || typeof value !== 'object') return false;
  const e = /** @type {Record<string, unknown>} */ (value);
  if (!['production', 'preview', 'local'].includes(String(e.environment)))
    return false;
  if (!SHA.test(String(e.appSha)) || !SHA.test(String(e.harnessSha)))
    return false;
  if (e.deploymentId !== null && typeof e.deploymentId !== 'string')
    return false;
  if (
    e.environment !== 'local' &&
    (typeof e.deploymentId !== 'string' ||
      !/^dpl_[A-Za-z0-9]+$/u.test(e.deploymentId))
  )
    return false;
  try {
    const origin = new URL(String(e.origin));
    const allowedHost =
      e.environment === 'local' ||
      origin.hostname.endsWith('.vercel.app') ||
      (e.environment === 'production' &&
        ['jov.ie', 'www.jov.ie'].includes(origin.hostname));
    return (
      allowedHost &&
      origin.origin === e.origin &&
      !origin.username &&
      !origin.password &&
      (origin.protocol === 'https:' ||
        (e.environment === 'local' && origin.protocol === 'http:'))
    );
  } catch {
    return false;
  }
}

/** Browser identity is supplied by the workflow after observing build-info. */
export function certEvidenceFromEnvironment(
  /** @type {Record<string, string | undefined>} */ env
) {
  const evidence = {
    environment: env.EXPECTED_VERCEL_ENVIRONMENT,
    appSha: env.EXPECTED_COMMIT_SHA,
    harnessSha: env.PROD_CERT_HARNESS_SHA,
    deploymentId: env.PROD_CERT_DEPLOYMENT_ID ?? null,
    origin: env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN,
  };
  return isCertEvidence(evidence) ? evidence : null;
}

/**
 * Case ownership declares where a proof can run; public serving stays live.
 * @returns {CertEvidence['environment'][]}
 */
export function checkEnvironments(
  /** @type {string} */ surface,
  /** @type {string} */ checkId
) {
  const cases = Object.entries(CONE_CASE_PRODUCERS).filter(
    ([, producer]) =>
      producer.surface === surface &&
      requiredCheckIds(producer).includes(checkId)
  );
  if (!cases.length)
    return PREVIEW_BROWSER_CHECKS.has(checkId) || checkId.startsWith('jank.')
      ? ['production', 'preview']
      : ['production'];
  return cases.reduce(
    (allowed, [id, producer]) => {
      const explicit = /** @type {{ environments?: string[] }} */ (producer)
        .environments;
      const phase = CONE_CASES[id].phase;
      const publicCheck =
        phase === 'entry' ||
        [
          'cone-claim-invalid-input-fails-safely',
          'cone-offer-price-canonical',
          'cone-offer-no-contradictory-pricing',
          'cone-checkout-no-false-paid-return',
        ].includes(id);
      const environments =
        explicit ?? (publicCheck ? ['production'] : ['production', 'preview']);
      return allowed.filter(environment => environments.includes(environment));
    },
    /** @type {CertEvidence['environment'][]} */ ([
      'production',
      'preview',
      'local',
    ])
  );
}

/** @param {any} check @param {string} surface @param {EvidenceTarget} target */
export function evidenceProblem(check, surface, target) {
  const evidence = check?.evidence;
  if (!isCertEvidence(evidence))
    return 'missing or invalid environment/build identity';
  if (evidence.appSha !== (target.carriedFrom ?? target.appSha))
    return 'evidence app SHA does not match the qualified release';
  if (!checkEnvironments(surface, check.id).includes(evidence.environment))
    return `${evidence.environment} cannot prove this check`;
  if (
    !target.carriedFrom &&
    evidence.environment === 'production' &&
    Object.hasOwn(target, 'deploymentId') &&
    !target.deploymentId
  )
    return 'served production deployment identity is missing';
  if (
    !target.carriedFrom &&
    evidence.environment === 'production' &&
    target.deploymentId &&
    evidence.deploymentId !== target.deploymentId
  )
    return 'evidence deployment does not match served production';
  return null;
}

/** Keep wrong-target observations visible, but never turn them into proof. */
export function qualifyCheck(
  /** @type {any} */ check,
  /** @type {string} */ surface,
  /** @type {EvidenceTarget} */ target
) {
  const reason = evidenceProblem(check, surface, target);
  return reason
    ? {
        ...check,
        status: 'blocked',
        evidence: isCertEvidence(check.evidence) ? check.evidence : null,
        failureClass: 'evidence',
        summary:
          `${reason}; observed ${check.status}: ${check.summary ?? ''}`.slice(
            0,
            1500
          ),
      }
    : {
        ...check,
        evidence: check.evidence,
        ...(check.status === 'failed'
          ? { failureClass: check.failureClass ?? 'unknown' }
          : {}),
      };
}

/**
 * New Preview proof is provisional until producer integrity succeeds.
 * The post-deploy Preview jobs publish `producer_integrity=success` when the
 * harness finished recording the steps file after a completed journey attempt,
 * even if Playwright exits non-zero for a later product/provider failure.
 * That keeps observed claim passes from being masked as harness blocks.
 */
export function qualifyCollectedCheck(
  /** @type {any} */ check,
  /** @type {string} */ surface,
  /** @type {EvidenceTarget} */ target,
  /** @type {string} */ previewJobStatus
) {
  const qualified = qualifyCheck(check, surface, target);
  if (
    qualified.status !== 'passed' ||
    qualified.evidence?.environment !== 'preview' ||
    previewJobStatus === 'success'
  )
    return qualified;
  const status = ['failure', 'cancelled', 'skipped'].includes(previewJobStatus)
    ? previewJobStatus
    : 'unknown';
  return {
    ...qualified,
    status: 'blocked',
    failureClass: 'harness',
    summary:
      `Preview producer job ${status}; observed passed: ${qualified.summary ?? ''}`.slice(
        0,
        1500
      ),
  };
}

/** Original checks, without the bookkeeping marker on a carried receipt. */
export function exercisedChecks(/** @type {any} */ checks) {
  return Array.isArray(checks)
    ? checks.filter(
        check => !['carried-forward', 'certified-on-served'].includes(check?.id)
      )
    : [];
}

/** A case may require cleanup proof without adding another journey case. */
export function requiredCheckIds(
  /** @type {{checkId: string, requiredCheckIds?: readonly string[]}} */ producer
) {
  return [producer.checkId, ...(producer.requiredCheckIds ?? [])];
}

/** Missing check-level proof cannot be reused as a certified surface. */
export function surfaceEvidenceProblem(
  /** @type {any} */ checks,
  /** @type {string} */ surface,
  /** @type {EvidenceTarget} */ target
) {
  const exercised = exercisedChecks(checks);
  if (!exercised.length)
    return 'no exercised checks with environment/build identity';
  for (const check of exercised) {
    if (check.status !== 'passed')
      return `${check.id}: ${check.status ?? 'unknown'}`;
    const problem = evidenceProblem(check, surface, target);
    if (problem) return `${check.id}: ${problem}`;
  }
  const required = Object.values(CONE_CASE_PRODUCERS).filter(
    producer => producer.surface === surface
  );
  const absent = required
    .flatMap(requiredCheckIds)
    .find(id => !exercised.some(check => check.id === id));
  return absent ? `required case check ${absent} is missing` : null;
}

/** Registered cases without a produced result explicitly block their surface. */
export function missingCaseChecks(
  /** @type {string} */ surface,
  /** @type {any[]} */ checks,
  /** @type {string} */ at
) {
  const required = new Set(
    Object.values(CONE_CASE_PRODUCERS)
      .filter(producer => producer.surface === surface)
      .flatMap(requiredCheckIds)
  );
  return [...required]
    .filter(id => !checks.some(check => check.id === id))
    .map(id => ({
      id,
      status: 'blocked',
      startedAt: at,
      endedAt: at,
      failureClass: 'harness',
      summary: 'required case producer did not emit evidence for this release',
    }));
}

/** A boolean alone cannot stand in for the required fixed-denominator certificate. */
export function isCompleteCertificate(/** @type {any} */ verdict) {
  return (
    verdict?.certified === true &&
    verdict.notGreen?.length === 0 &&
    verdict.casesNotGreen?.length === 0 &&
    verdict.scoreboard?.total === Object.keys(CONE_CASES).length &&
    verdict.scoreboard.counts.passed === verdict.scoreboard.total
  );
}

/** The certifier observes production; the --origin argument alone proves nothing. */
export function servedBuildBlocker(
  /** @type {{sha: string, environment?: string | null}} */ served,
  /** @type {string | null} */ expectedSha,
  /** @type {string} */ at
) {
  if (
    served.environment === 'production' &&
    (!expectedSha || served.sha === expectedSha)
  )
    return null;
  const wrongEnvironment = served.environment !== 'production';
  return {
    id: wrongEnvironment
      ? 'served-environment-production'
      : 'served-sha-matches-promotion',
    status: 'blocked',
    startedAt: at,
    endedAt: at,
    failureClass: 'evidence',
    summary: wrongEnvironment
      ? `origin reports ${served.environment ?? 'unknown'} environment; no production proof recorded`
      : `production serves ${served.sha.slice(0, 8)}, promotion was ${expectedSha?.slice(0, 8)}; no evidence recorded for the promoted build`,
  };
}
