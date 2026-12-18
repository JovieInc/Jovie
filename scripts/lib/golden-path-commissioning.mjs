/**
 * Commissioning of the complete Golden Path qualification, not auth/billing
 * readiness. The two legacy journey artifacts come from one combined spec;
 * independent component, security, migration and runtime gates do not read this.
 *
 * Founder decision 2026-12-06: unfinished pre-MVP qualification reports failures
 * without freezing releases. Only an explicitly accepted production baseline
 * commissions this product guarantee; a lucky green run never flips the policy.
 * The checked-in policy is read from the trusted workflow checkout, never env.
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

export const COMMISSIONING_SCHEMA = 'jovie.golden-path-commissioning/v1';
export const BASELINE_SCHEMA = 'jovie.golden-path-accepted-baseline/v1';
export const QUALIFICATION = 'golden-path-end-to-end';
export const COMMISSIONING_FILE =
  '.github/ci-harness/golden-path-commissioning.json';
const POLICY_URL = new URL(`../../${COMMISSIONING_FILE}`, import.meta.url);
const SHA = /^[0-9a-f]{40}$/u;
const RUN =
  /^https:\/\/github\.com\/JovieInc\/Jovie\/actions\/runs\/[1-9][0-9]*(?:\/attempts\/[1-9][0-9]*)?$/u;
const text = value => typeof value === 'string' && value.trim().length > 0;
const instant = value => text(value) && Number.isFinite(Date.parse(value));

/** @param {string | URL} [path] */
export function readCommissioningPolicy(path = POLICY_URL) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { schema: 'unreadable-commissioning-policy' };
  }
}

/** A source-controlled acceptance receipt, with the three exact proof runs. */
export function baselineProblem(baseline) {
  if (
    baseline?.schema !== BASELINE_SCHEMA ||
    baseline.qualification !== QUALIFICATION
  )
    return 'accepted baseline has an unknown schema or qualification';
  if (
    !SHA.test(String(baseline.candidateSha ?? '')) ||
    !/^dpl_[A-Za-z0-9]+$/u.test(String(baseline.deploymentId ?? ''))
  )
    return 'accepted baseline needs the exact production SHA and deployment';
  if (baseline.environment !== 'production' || baseline.outcome !== 'passed')
    return 'accepted baseline must prove the complete flow on production';
  if (
    !instant(baseline.verifiedAt) ||
    !instant(baseline.acceptedAt) ||
    Date.parse(baseline.acceptedAt) < Date.parse(baseline.verifiedAt) ||
    !text(baseline.acceptedBy)
  )
    return 'accepted baseline needs ordered verification and explicit acceptance';
  for (const key of ['stagingRunUrl', 'journeyRunUrl', 'productionRunUrl'])
    if (!RUN.test(String(baseline[key] ?? '')))
      return `accepted baseline needs ${key}`;
  return null;
}

export function commissioningProblem(policy) {
  if (
    policy?.schema !== COMMISSIONING_SCHEMA ||
    policy.qualification !== QUALIFICATION
  )
    return 'unknown commissioning policy';
  if (
    !text(policy.decision?.authority) ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(String(policy.decision?.date ?? '')) ||
    !text(policy.decision?.reason)
  )
    return 'commissioning policy needs its product decision';
  if (policy.state === 'uncommissioned')
    return policy.acceptedBaseline === null
      ? null
      : 'an accepted baseline cannot be uncommissioned';
  if (policy.state === 'commissioned')
    return baselineProblem(policy.acceptedBaseline);
  return 'unknown commissioning state';
}

export function qualificationIsUncommissioned(policy) {
  return (
    commissioningProblem(policy) === null && policy.state === 'uncommissioned'
  );
}

/** The only supported transition. Commissioning is explicit and monotonic. */
export function commissionQualification(policy, baseline) {
  const problem = commissioningProblem(policy) ?? baselineProblem(baseline);
  if (problem) throw new Error(problem);
  if (policy.state === 'commissioned') {
    if (isDeepStrictEqual(policy.acceptedBaseline, baseline)) return policy;
    throw new Error(
      'the accepted baseline is immutable; commissioning cannot be reset'
    );
  }
  return { ...policy, state: 'commissioned', acceptedBaseline: baseline };
}

/** Validate a policy edit against its previously trusted state. */
export function commissioningTransitionProblem(previous, next) {
  const problem = commissioningProblem(previous) ?? commissioningProblem(next);
  if (problem) return problem;
  if (
    previous.state === 'commissioned' &&
    (next.state !== 'commissioned' ||
      !isDeepStrictEqual(previous.acceptedBaseline, next.acceptedBaseline))
  )
    return 'commissioning cannot be downgraded or its accepted baseline replaced';
  return null;
}
