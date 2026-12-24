/**
 * ACQUISITION_ELIGIBLE (JOV-7696): a derived, fail-closed predicate over the
 * $12 artist revenue cone.
 *
 * It composes receipts that existing owners already produce (the M2
 * revenue-path canary, the auth/signup and public-profile canaries, the
 * Stripe test-mode Golden Path lane, and the dogfood-excluded founder
 * funnel). It holds no state and has no manual toggle: the predicate turns
 * true only when every required receipt is currently green, and turns back
 * to false the moment one goes red, stale, or missing.
 *
 * Consumers (Summer company reads, the lead ramp, the outreach dispatcher)
 * gate deliberate acquisition on it. It never gates inbound users or
 * unrelated product work.
 */

export const ACQUISITION_ELIGIBILITY_CONTRACT =
  'jovie.acquisition-eligibility/v1' as const;

/** Workflows whose latest completed main run is cone evidence. */
export const CONE_WORKFLOWS = {
  /** Includes the canonical artist profile certificate (JOV-6920). */
  revenuePath: 'm2-revenue-path-canary.yml',
  // Golden Path job (signup to refund) of the latest main golden-path.yml run.
  goldenPath: 'golden-path.yml#Golden Path (manual)',
  buyerEval: 'buyer-eval-gate.yml', // green only when buyer-eval/gate.mjs passes
} as const;

export type ConeEvidenceStatus = 'green' | 'red' | 'unknown';

export type AcquisitionEligibilityVerdict = 'ELIGIBLE' | 'BLOCKED' | 'UNKNOWN';

export interface ConeRequirement {
  readonly id: string;
  readonly label: string;
  readonly owner: string;
  /** What the owner does when this requirement is the first blocker. */
  readonly nextAction: string;
}

/**
 * Ordered along the customer journey: stranger → entry → signup/claim →
 * profile truth → $12 offer/checkout → activation → verified payment and
 * entitlement, plus the instrumentation that measures it. The first
 * non-green requirement in this order is the binding constraint.
 */
export const REVENUE_CONE_REQUIREMENTS = [
  {
    id: 'entry',
    label: 'Homepage entry is reachable and shows the claim handoff',
    owner: 'engineering (M2 revenue-path canary, JOV-6439)',
    nextAction:
      'Repair the signed-out homepage claim entry, then rerun the M2 revenue-path canary.',
  },
  {
    id: 'auth_signup',
    label: 'Signup, sign-in and onboarding entrypoints are healthy',
    owner: 'engineering (auth/signup canary, JOV-1871)',
    nextAction:
      'Repair the failing auth or onboarding surface, then rerun the auth-signup-onboarding canary.',
  },
  {
    id: 'claim',
    label: 'Claim and $12 Pro signup surfaces are truthful',
    owner: 'engineering (M2 revenue-path canary, JOV-6439)',
    nextAction:
      'Repair the pricing or Pro signup surface, then rerun the M2 revenue-path canary.',
  },
  {
    id: 'profile_truth',
    label: 'Canonical artist profile data is truthful',
    owner:
      'engineering (public-profile canary + canonical profile certificate, JOV-6920)',
    nextAction:
      'Repair the failing profile check, then rerun the public-profile canary and M2 workflow.',
  },
  {
    // Tim, 2026-11-07: model the customers and run a would-they-buy test.
    // Green only on a passing buyer-eval gate (scripts/buyer-eval/gate.mjs),
    // which needs a positive canary. Since 2026-12-22 it gates outreach only
    // (OUTREACH_ONLY_REQUIREMENT_IDS), not a new artist's own signup.
    id: 'buyer_would_pay',
    label: 'Modeled buyers say they would pay for the current build',
    owner: 'buyer-eval gate (decisions/company/buyer-eval-gate-2026-10-31)',
    nextAction:
      'Fix the top objection in the latest no-pay buyer verdicts, then rerun the buyer-eval gate on the new build.',
  },
  {
    id: 'selected_rail',
    label: 'A currently supported commerce rail is selected',
    owner: 'commerce capability decision (JOV-8215)',
    nextAction:
      'Refresh the support matrix and select a rail backed by current provider-access evidence.',
  },
  {
    id: 'offer_checkout',
    label: 'The $12 Pro offer is current and checkout is gated correctly',
    owner: 'billing (M2 revenue-path canary, JOV-6439)',
    nextAction:
      'Repair the $12 price option or checkout gate, then rerun the M2 revenue-path canary.',
  },
  {
    id: 'jov6258_preflight',
    label: 'The JOV-6258 first-dollar Stripe preflight is current',
    owner: 'billing (JOV-6258)',
    nextAction:
      'Restore the canonical Stripe price and startup preflight, then rerun the commerce canary.',
  },
  {
    id: 'handoff_correlation',
    label: 'The agent handoff remains correlated through claim and checkout',
    owner: 'acquisition attribution (JOV-8217)',
    nextAction:
      'Restore the signed handoff correlation receipt before recommending agentic acquisition.',
  },
  {
    id: 'payment_journey',
    label: 'The selected rail has a verified payment journey',
    owner: 'billing Golden Path (JOV-8219)',
    nextAction:
      'Rerun the selected-rail payment journey through the existing Stripe Golden Path.',
  },
  {
    id: 'activation',
    label: 'Post-checkout activation surface is healthy',
    owner: 'billing (M2 revenue-path canary, JOV-6439)',
    nextAction:
      'Repair /billing/success or the checkout-session read, then rerun the M2 revenue-path canary.',
  },
  {
    id: 'payment_entitlement',
    label:
      'Verified payment, entitlement and refund pass end to end (Stripe test-mode Golden Path)',
    owner: 'billing (Golden Path lane, JOV-7192)',
    nextAction:
      'Fix the Golden Path lane failure tracked on JOV-7192, then rerun Golden Path Nightly.',
  },
  {
    id: 'reversal',
    label: 'Refund or cancellation reversal evidence is current',
    owner: 'billing Golden Path (JOV-8219)',
    nextAction:
      'Verify refund or cancellation reconciliation and entitlement revocation on the selected rail.',
  },
  {
    id: 'commerce_canary',
    label: 'The selected commerce canary passed with current evidence',
    owner: 'commerce certification (JOV-8221)',
    nextAction:
      'Run the bounded, human-approved canary only after every commerce prerequisite is green.',
  },
  {
    id: 'instrumentation',
    label:
      'Founder funnel is measurable with dogfood and test accounts excluded',
    owner: 'data (founder funnel, JOV-7484 / JOV-7362)',
    nextAction:
      'Restore the founder funnel read so traffic and conversion can be diagnosed.',
  },
] as const satisfies readonly ConeRequirement[];

export type ConeRequirementId =
  (typeof REVENUE_CONE_REQUIREMENTS)[number]['id'];

/** One receipt from an existing evidence owner. */
export interface ConeEvidence {
  readonly requirement: ConeRequirementId;
  /** Stable source id, e.g. `m2-revenue-path:live#claim`. */
  readonly source: string;
  readonly status: ConeEvidenceStatus;
  /** When the evidence was produced; null means the source never reported. */
  readonly observedAt: string | null;
  /** Longest age at which a green receipt still counts as current. */
  readonly maxAgeMs: number;
  readonly ref: string | null;
  readonly detail: string;
}

export interface EvaluatedConeEvidence extends ConeEvidence {
  /** Status after freshness: a stale or undated green reads as unknown. */
  readonly effectiveStatus: ConeEvidenceStatus;
}

export interface ConeRequirementResult {
  readonly id: ConeRequirementId;
  readonly label: string;
  readonly status: ConeEvidenceStatus;
  readonly owner: string;
  readonly nextAction: string;
  readonly explanation: string;
  readonly evidence: readonly EvaluatedConeEvidence[];
}

export interface AcquisitionEligibility {
  readonly contract: typeof ACQUISITION_ELIGIBILITY_CONTRACT;
  // Receipt-continuity id: the cone keeps its historical name; the offer is $12/mo.
  readonly cone: '$199-artist-pro';
  readonly evaluatedAt: string;
  /** True only when every requirement is currently green. */
  readonly eligible: boolean;
  readonly verdict: AcquisitionEligibilityVerdict;
  readonly requirements: readonly ConeRequirementResult[];
  /** Non-green requirements in journey order. */
  readonly blockers: readonly ConeRequirementResult[];
  /** The binding constraint to work instead of buying more traffic. */
  readonly firstBlocker: ConeRequirementResult | null;
  /** What a growth/revenue planner must do with this result. */
  readonly policy: {
    readonly outboundAcquisition: 'allowed' | 'blocked';
    readonly inbound: 'serve';
    readonly instruction: string;
  };
}

function effectiveStatus(
  evidence: ConeEvidence,
  nowMs: number
): ConeEvidenceStatus {
  if (evidence.status !== 'green') return evidence.status;
  if (!evidence.observedAt) return 'unknown';
  const observedMs = Date.parse(evidence.observedAt);
  if (!Number.isFinite(observedMs)) return 'unknown';
  // A receipt dated in the future cannot be trusted as current.
  if (observedMs > nowMs + 5 * 60_000) return 'unknown';
  return nowMs - observedMs <= evidence.maxAgeMs ? 'green' : 'unknown';
}

function worst(statuses: readonly ConeEvidenceStatus[]): ConeEvidenceStatus {
  if (statuses.length === 0) return 'unknown';
  if (statuses.includes('red')) return 'red';
  if (statuses.includes('unknown')) return 'unknown';
  return 'green';
}

function explain(
  status: ConeEvidenceStatus,
  evidence: readonly EvaluatedConeEvidence[]
): string {
  if (evidence.length === 0) return 'No evidence source reported a receipt.';
  if (status === 'green') return 'All receipts are green and current.';
  const failing = evidence.filter(item => item.effectiveStatus !== 'green');
  return failing
    .map(item => {
      const stale =
        item.status === 'green' && item.effectiveStatus === 'unknown'
          ? ' (green but stale or undated)'
          : '';
      return `${item.source}: ${item.effectiveStatus}${stale} - ${item.detail}`;
    })
    .join('; ');
}

function policyInstruction(firstBlocker: ConeRequirementResult | null) {
  if (!firstBlocker) {
    return 'The $12 cone is green: outbound acquisition may be recommended, sized from current funnel conversion.';
  }
  return `Do not recommend outbound acquisition or more traffic. Work the first blocking receipt instead: ${firstBlocker.label} (${firstBlocker.status}). Owner: ${firstBlocker.owner}. Next: ${firstBlocker.nextAction}`;
}

export function evaluateAcquisitionEligibility(input: {
  readonly evidence: readonly ConeEvidence[];
  readonly now: Date;
}): AcquisitionEligibility {
  const nowMs = input.now.getTime();
  const requirements: ConeRequirementResult[] = REVENUE_CONE_REQUIREMENTS.map(
    requirement => {
      const evidence = input.evidence
        .filter(item => item.requirement === requirement.id)
        .map(item => ({
          ...item,
          effectiveStatus: effectiveStatus(item, nowMs),
        }));
      const status = worst(evidence.map(item => item.effectiveStatus));
      return {
        evidence,
        explanation: explain(status, evidence),
        id: requirement.id,
        label: requirement.label,
        nextAction: requirement.nextAction,
        owner: requirement.owner,
        status,
      };
    }
  );

  const blockers = requirements.filter(item => item.status !== 'green');
  const firstBlocker = blockers[0] ?? null;
  const eligible = blockers.length === 0;
  let verdict: AcquisitionEligibilityVerdict = 'ELIGIBLE';
  if (blockers.some(item => item.status === 'red')) verdict = 'BLOCKED';
  else if (!eligible) verdict = 'UNKNOWN';

  return {
    blockers,
    cone: '$199-artist-pro',
    contract: ACQUISITION_ELIGIBILITY_CONTRACT,
    eligible,
    evaluatedAt: input.now.toISOString(),
    firstBlocker,
    policy: {
      inbound: 'serve',
      instruction: policyInstruction(firstBlocker),
      outboundAcquisition: eligible ? 'allowed' : 'blocked',
    },
    requirements,
    verdict,
  };
}

/**
 * Tim, 2026-12-22 ("Open signups"): these seven receipts gate outreach only.
 * The buyer eval and the commerce-rail receipts certify agentic acquisition
 * and the bounded commerce canary; none protects a real artist's own signup,
 * so a red or missing one keeps outbound blocked but no longer waitlists an
 * artist who arrived on their own. Every other requirement (entry, signup,
 * claim, profile truth, the Pro checkout, activation, verified payment with
 * entitlement and refund, and the funnel read) still gates admission.
 */
export const OUTREACH_ONLY_REQUIREMENT_IDS = [
  'buyer_would_pay',
  'selected_rail',
  'jov6258_preflight',
  'handoff_correlation',
  'payment_journey',
  'reversal',
  'commerce_canary',
] as const satisfies readonly ConeRequirementId[];

const OUTREACH_ONLY = new Set<ConeRequirementId>(OUTREACH_ONLY_REQUIREMENT_IDS);

/** Requirements that must be green and current before a new artist is admitted. */
export const SIGNUP_ADMISSION_REQUIREMENT_IDS: readonly ConeRequirementId[] =
  REVENUE_CONE_REQUIREMENTS.map(item => item.id).filter(
    id => !OUTREACH_ONLY.has(id)
  );

/**
 * Admission verdict for a new artist's own signup. Fails closed: a missing,
 * duplicated or non-green signup requirement is not ELIGIBLE. Outreach keeps
 * using `eligible` / `policy.outboundAcquisition`, which still need all 15.
 */
export function signupAdmissionVerdict(
  report: {
    readonly eligible?: unknown;
    readonly verdict?: unknown;
    readonly requirements?: readonly {
      readonly id: string;
      readonly status: ConeEvidenceStatus;
    }[];
  } | null
): AcquisitionEligibilityVerdict {
  if (!report) return 'UNKNOWN';
  if (report.eligible === true && report.verdict === 'ELIGIBLE') {
    return 'ELIGIBLE';
  }
  const rows = Array.isArray(report.requirements) ? report.requirements : [];
  const statuses = SIGNUP_ADMISSION_REQUIREMENT_IDS.map(id => {
    const matching = rows.filter(row => row.id === id);
    return matching.length === 1 ? matching[0].status : 'unknown';
  });
  if (statuses.includes('red')) return 'BLOCKED';
  if (rows.length > 0 && statuses.every(status => status === 'green')) {
    return 'ELIGIBLE';
  }
  // An outreach-only failure must not turn an unanswered signup check into a
  // signup failure.
  return rows.length === 0 && report.verdict === 'BLOCKED'
    ? 'BLOCKED'
    : 'UNKNOWN';
}

/** Fail-closed result for when the evidence could not be composed at all. */
export function unknownAcquisitionEligibility(
  now: Date,
  reason: string
): AcquisitionEligibility {
  return evaluateAcquisitionEligibility({
    evidence: REVENUE_CONE_REQUIREMENTS.map(requirement => ({
      detail: reason,
      maxAgeMs: 0,
      observedAt: null,
      ref: null,
      requirement: requirement.id,
      source: 'acquisition-eligibility:composer',
      status: 'unknown' as const,
    })),
    now,
  });
}

/** One-line reason for logs, ramp reasons and dispatcher skips. */
export function describeAcquisitionBlock(
  eligibility: Pick<AcquisitionEligibility, 'verdict' | 'firstBlocker'>
): string {
  const blocker = eligibility.firstBlocker;
  if (!blocker) return 'ACQUISITION_ELIGIBLE: the $12 cone is green.';
  return `ACQUISITION_ELIGIBLE is false (${eligibility.verdict}): first blocker ${blocker.id} is ${blocker.status}. ${blocker.nextAction}`;
}
