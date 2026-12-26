import 'server-only';

import { signupAdmissionVerdict } from '@/lib/acquisition/eligibility';
import { readCachedAcquisitionEligibility } from '@/lib/acquisition/eligibility.server';
import {
  countOpenCohortLearnings,
  MAX_OPEN_COHORT_LEARNINGS,
} from '@/lib/waitlist/cohort-learnings';
import {
  AdmissionUndecidedError,
  type GoldenPathAdmissionDecision,
} from '@/lib/waitlist/golden-path-admission';
import { readStagingSignupVerdict } from './staging-signup-verdict.server';

export type FreshAdmissionEvidenceHold =
  | 'golden_path_not_green'
  | 'open_learnings'
  | 'learnings_unavailable';

/**
 * `new_signup` is an artist's own signup: it needs the signup requirements
 * only. `all_receipts` (the default, used by the waitlist auto-accept drain)
 * still needs all 15, so people already on the waitlist are not drained or
 * emailed by the narrower gate (Tim, 2026-12-22, new artists only).
 */
export type AdmissionEvidenceScope = 'new_signup' | 'all_receipts';

/**
 * Fail-closed evidence for one automatic admission attempt.
 * Use cached evidence outside isolated staging. Cohort learnings are read fresh:
 * the 60s throttle cache must not survive a serialization retry or a stale
 * caller decision. Unreadable evidence holds. Readiness is checked first so
 * a red or missing verdict does not probe Linear.
 */
export async function readFreshAdmissionEvidenceHold(
  scope: AdmissionEvidenceScope = 'all_receipts',
  options: { readonly deferWhenUndecided?: boolean } = {}
): Promise<FreshAdmissionEvidenceHold | null> {
  const staging =
    scope === 'new_signup' ? await readStagingSignupVerdict() : undefined;
  const report =
    staging === undefined
      ? await readCachedAcquisitionEligibility().catch(() => null)
      : null;
  const verdict = staging ?? signupAdmissionVerdict(report);
  if (options.deferWhenUndecided && verdict === 'UNKNOWN') {
    throw new AdmissionUndecidedError();
  }
  const ready =
    scope === 'new_signup'
      ? verdict === 'ELIGIBLE'
      : report?.eligible === true && report.verdict === 'ELIGIBLE';
  if (!ready) return 'golden_path_not_green';
  const openLearnings = await countOpenCohortLearnings();
  if (openLearnings === null) return 'learnings_unavailable';
  if (openLearnings >= MAX_OPEN_COHORT_LEARNINGS) return 'open_learnings';
  return null;
}

/**
 * Downgrade a caller-supplied admit when fresh evidence is missing or red. A
 * caller that can retry passes `deferWhenUndecided`: missing evidence then
 * throws `AdmissionUndecidedError` instead of being recorded as a hold.
 */
export async function holdStaleGoldenPathAdmission(
  decision: GoldenPathAdmissionDecision | undefined,
  options: { readonly deferWhenUndecided?: boolean } = {}
): Promise<GoldenPathAdmissionDecision | undefined> {
  if (!decision?.admit) return decision;
  const evidenceHold = await readFreshAdmissionEvidenceHold(
    'new_signup',
    options
  );
  if (!evidenceHold) return decision;
  return { admit: false, reason: `hold_${evidenceHold}` };
}
