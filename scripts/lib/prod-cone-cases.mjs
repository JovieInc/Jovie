/**
 * JOV-6920 full-cone case registry for the production golden-path
 * certification (scripts/prod-cert.mjs).
 *
 * The certification previously reported per-surface receipts only (8
 * surfaces); the JOV-6920 revenue gate requires the full 31-case cone —
 * stranger → entry → claim/auth → free state → offer → checkout/payment →
 * activation, including the failure/cancel/retry paths — to have a FIXED
 * denominator scoreboard (JOV-8370's no-silently-growing-denominator rule).
 *
 * The 31 cases are JOV-6920 §2 "Required checks", enumerated one case per
 * bullet (the compound "success/cancel/failure paths" bullet is three cases):
 *   entry 4 · claim/auth 6 · free state 4 · offer 5 · checkout/payment 8 ·
 *   post-pay activation 4 = 31. The measurement/receipts section is the
 *   receipt machinery itself (startedAt/endedAt/blocker per check), not a
 *   case.
 *
 * Every case maps to concrete producers:
 *  - checkIds on a certification surface receipt (run every cert), or
 *  - uncovered: no producer exists on the landed-production cert yet. The
 *    reason names the exact unblock. Uncovered is never counted as passed.
 *
 * This registry is frozen: adding/removing a case is a JOV-6920/JOV-8370
 * scope change with a new count, never a silent denominator edit.
 */

/** @type {Record<string, {phase: string, requirement: string}>} */
export const CONE_CASES = Object.freeze({
  'cone-entry-landing-renders': {
    phase: 'entry',
    requirement:
      'User lands on the correct current entry surface (anonymous front door renders)',
  },
  'cone-entry-claim-handoff': {
    phase: 'entry',
    requirement:
      'CTA/handoff matches the certified current product (claim CTA marker on the landing surface)',
  },
  'cone-entry-identity-survives-redirects': {
    phase: 'entry',
    requirement:
      'Candidate/profile identity survives redirects (/start?handle= keeps the handle through server redirects)',
  },
  'cone-entry-no-dead-route': {
    phase: 'entry',
    requirement:
      'No dead or misleading route on the entry path (/claim/start renders)',
  },
  'cone-claim-intent-survives-auth': {
    phase: 'claim',
    requirement: 'Claim intent survives auth',
  },
  'cone-claim-correct-artist-claimed': {
    phase: 'claim',
    requirement: 'Correct artist/profile is claimed',
  },
  'cone-claim-imported-state-preserved': {
    phase: 'claim',
    requirement: 'Existing imported state is preserved',
  },
  'cone-claim-refresh-back-retry-recoverable': {
    phase: 'claim',
    requirement: 'Refresh/back/retry are recoverable',
  },
  'cone-claim-duplicate-ownership-prevented': {
    phase: 'claim',
    requirement: 'Duplicate ownership/profile creation is prevented',
  },
  'cone-claim-invalid-input-fails-safely': {
    phase: 'claim',
    requirement:
      'Invalid/mismatched artist cases fail safely and truthfully (junk claim input never 500s or renders an error page)',
  },
  'cone-free-profile-useful': {
    phase: 'free',
    requirement: 'Free profile is complete enough to be genuinely useful',
  },
  'cone-free-ownership-understood': {
    phase: 'free',
    requirement:
      'User understands what they own and what Jovie has already done',
  },
  'cone-free-no-reentry-imported-info': {
    phase: 'free',
    requirement: 'No required re-entry of imported information',
  },
  'cone-free-capabilities-truthful': {
    phase: 'free',
    requirement: 'Visible capabilities are truthful (fresh user first value)',
  },
  'cone-offer-price-canonical': {
    phase: 'offer',
    requirement:
      'Price/package/copy match canonical billing truth (payable Pro option is the canonical $12/month Artist Presence price)',
  },
  'cone-offer-context-skippable': {
    phase: 'offer',
    requirement:
      'Offer appears in the intended context and is skippable where designed',
  },
  'cone-offer-free-state-not-falsely-degraded': {
    phase: 'offer',
    requirement: 'Free state is not falsely degraded to force payment',
  },
  'cone-offer-one-time-state-correct': {
    phase: 'offer',
    requirement: 'One-time/onboarding offer state behaves correctly',
  },
  'cone-offer-no-contradictory-pricing': {
    phase: 'offer',
    requirement:
      'No legacy/contradictory pricing on the payable rail (one monthly Artist Presence price exists in checkout pricing options)',
  },
  'cone-checkout-launches-owned-context': {
    phase: 'checkout',
    requirement: 'Checkout launches from the correct owned profile/context',
  },
  'cone-checkout-success-truthful': {
    phase: 'checkout',
    requirement: 'Checkout success path is truthful',
  },
  'cone-checkout-cancel-truthful': {
    phase: 'checkout',
    requirement: 'Checkout cancel path is truthful',
  },
  'cone-checkout-failure-truthful': {
    phase: 'checkout',
    requirement: 'Checkout failure path is truthful',
  },
  'cone-checkout-payment-is-authority': {
    phase: 'checkout',
    requirement: 'Verified Stripe payment is the authority for paid success',
  },
  'cone-checkout-entitlement-agrees': {
    phase: 'checkout',
    requirement: 'Entitlement agrees with payment',
  },
  'cone-checkout-retry-idempotent': {
    phase: 'checkout',
    requirement: 'Refresh/retry/webhook redelivery are idempotent/reconcilable',
  },
  'cone-checkout-no-false-paid-return': {
    phase: 'checkout',
    requirement:
      'No false paid state from a return-page redirect alone (unauthenticated /billing/success never renders an active paid plan)',
  },
  'cone-activation-immediate-value': {
    phase: 'activation',
    requirement: 'The user immediately sees a coherent next state/value',
  },
  'cone-activation-no-dead-end': {
    phase: 'activation',
    requirement: 'No legacy unlock-tile/dead-end experience',
  },
  'cone-activation-visible-path': {
    phase: 'activation',
    requirement: 'The paid promise has a visible activation path',
  },
  'cone-activation-continue-without-rescue': {
    phase: 'activation',
    requirement: 'The user can continue without founder/manual intervention',
  },
});

export const CONE_CASE_IDS = Object.keys(CONE_CASES);

export const CONE_CASE_COUNT = CONE_CASE_IDS.length;

/**
 * Why a case has no producer on the landed-production certification yet.
 * These are the exact unblocks; none can be closed by this registry —
 * claim walks need the JOV-9826 canary reset (no public profile per run),
 * payment walks need the sanctioned canary checkout producer.
 */
export const CONE_UNCOVERED_REASONS = Object.freeze({});

/**
 * Cases with a producer on the cert. `checks` maps case id -> check id on
 * the named surface receipt. The check itself lives in
 * scripts/lib/prod-cert.mjs (anonymous checks) or is produced by the
 * post-deploy browser smoke (folded in as steps).
 */
/** @type {Readonly<Record<string, { surface: string, checkId: string, environments?: string[], requiredCheckIds?: string[] }>>} */
export const CONE_CASE_PRODUCERS = Object.freeze({
  // Executed by golden-path.spec on an isolated, identical-build Preview.
  // Registering a producer never turns absent/unexecuted evidence into a pass.
  'cone-claim-intent-survives-auth': {
    surface: 'claim',
    checkId: 'cone-claim-intent-survives-auth',
    environments: ['preview'],
  },
  'cone-claim-imported-state-preserved': {
    surface: 'claim',
    checkId: 'cone-claim-imported-state-preserved',
    environments: ['preview'],
  },
  'cone-claim-refresh-back-retry-recoverable': {
    surface: 'claim',
    checkId: 'cone-claim-refresh-back-retry-recoverable',
    environments: ['preview'],
  },
  'cone-claim-duplicate-ownership-prevented': {
    surface: 'claim',
    checkId: 'cone-claim-duplicate-ownership-prevented',
    environments: ['preview'],
    requiredCheckIds: ['claim-journey-reset-readback'],
  },
  'cone-free-ownership-understood': {
    surface: 'onboarding',
    checkId: 'cone-free-ownership-understood',
    environments: ['preview'],
  },
  'cone-free-no-reentry-imported-info': {
    surface: 'onboarding',
    checkId: 'cone-free-no-reentry-imported-info',
    environments: ['preview'],
    requiredCheckIds: ['onboarding-anonymous-transcript-readback'],
  },
  'cone-offer-context-skippable': {
    surface: 'checkout',
    checkId: 'cone-offer-context-skippable',
    environments: ['preview'],
  },
  'cone-offer-free-state-not-falsely-degraded': {
    surface: 'checkout',
    checkId: 'cone-offer-free-state-not-falsely-degraded',
    environments: ['preview'],
  },
  'cone-offer-one-time-state-correct': {
    surface: 'checkout',
    checkId: 'cone-offer-one-time-state-correct',
    environments: ['preview'],
  },
  'cone-entry-landing-renders': {
    surface: 'landing',
    checkId: 'landing-renders',
  },
  'cone-entry-claim-handoff': {
    surface: 'landing',
    checkId: 'landing-claim-handoff',
  },
  'cone-entry-identity-survives-redirects': {
    surface: 'claim',
    checkId: 'start-preserves-handle',
  },
  'cone-entry-no-dead-route': {
    surface: 'claim',
    checkId: 'claim-start-renders',
  },
  'cone-claim-correct-artist-claimed': {
    surface: 'claim',
    checkId: 'claimed-profile-owned',
  },
  'cone-claim-invalid-input-fails-safely': {
    surface: 'claim',
    checkId: 'invalid-claim-input-fails-safely',
  },
  'cone-free-profile-useful': {
    surface: 'onboarding',
    checkId: 'dashboard-first-value',
  },
  'cone-free-capabilities-truthful': {
    surface: 'onboarding',
    checkId: 'fresh-user-onboarding-first-value',
  },
  'cone-offer-price-canonical': {
    surface: 'checkout',
    checkId: 'offer-canonical-pricing',
  },
  'cone-offer-no-contradictory-pricing': {
    surface: 'checkout',
    checkId: 'offer-no-contradictory-pricing',
  },
  'cone-checkout-launches-owned-context': {
    surface: 'checkout',
    checkId: 'cone-checkout-launches-owned-context',
    environments: ['preview'],
  },
  // JOV-9826 canary-claim-checkout.spec.ts (Stripe TEST mode only) — check
  // ids match the case ids the producer emits via certStep.
  'cone-checkout-success-truthful': {
    surface: 'checkout',
    checkId: 'cone-checkout-success-truthful',
  },
  'cone-checkout-cancel-truthful': {
    surface: 'checkout',
    checkId: 'cone-checkout-cancel-truthful',
  },
  'cone-checkout-failure-truthful': {
    surface: 'checkout',
    checkId: 'cone-checkout-failure-truthful',
  },
  'cone-checkout-payment-is-authority': {
    surface: 'checkout',
    checkId: 'cone-checkout-payment-is-authority',
  },
  'cone-checkout-entitlement-agrees': {
    surface: 'checkout',
    checkId: 'cone-checkout-entitlement-agrees',
    environments: ['preview'],
    requiredCheckIds: ['paid-journey-reset-readback'],
  },
  'cone-checkout-retry-idempotent': {
    surface: 'checkout',
    checkId: 'cone-checkout-retry-idempotent',
  },
  'cone-checkout-no-false-paid-return': {
    surface: 'checkout',
    checkId: 'return-page-no-false-paid',
  },
  'cone-activation-immediate-value': {
    surface: 'onboarding',
    checkId: 'cone-activation-immediate-value',
  },
  'cone-activation-no-dead-end': {
    surface: 'onboarding',
    checkId: 'cone-activation-no-dead-end',
  },
  'cone-activation-visible-path': {
    surface: 'onboarding',
    checkId: 'cone-activation-visible-path',
  },
  'cone-activation-continue-without-rescue': {
    surface: 'onboarding',
    checkId: 'cone-activation-continue-without-rescue',
  },
});

const CASE_STATUSES = ['passed', 'failed', 'blocked', 'uncovered'];

/**
 * Build the fixed-denominator scoreboard from one cert run's receipts.
 * A case's status is the status of its produced check; a missing producer
 * is `uncovered` (never passed, never silently absent).
 * @param {ReadonlyArray<{surface: string, status: string, blocker?: string | null, checks: ReadonlyArray<{id: string, status: string, summary: string}>}>} receipts
 */
export function coneScoreboard(receipts) {
  const checkIndex = new Map();
  for (const receipt of receipts ?? []) {
    for (const check of receipt.checks ?? []) {
      checkIndex.set(`${receipt.surface}:${check.id}`, check);
    }
    // A whole-surface block (e.g. served-sha mismatch) also blocks the
    // surface's produced cases that never ran. Never clobber a check that
    // already executed (passed/failed/blocked) — only fill absent keys.
    if (receipt.status === 'blocked' && receipt.blocker) {
      for (const producer of Object.values(CONE_CASE_PRODUCERS)) {
        if (producer.surface !== receipt.surface) continue;
        const key = `${receipt.surface}:${producer.checkId}`;
        if (checkIndex.has(key)) continue;
        checkIndex.set(key, {
          id: producer.checkId,
          status: 'blocked',
          summary: receipt.blocker,
        });
      }
    }
  }
  const cases = CONE_CASE_IDS.map(id => {
    const meta = CONE_CASES[id];
    const producer = CONE_CASE_PRODUCERS[id];
    if (!producer) {
      return {
        id,
        phase: meta.phase,
        requirement: meta.requirement,
        status: 'uncovered',
        checkId: null,
        surface: null,
        summary: CONE_UNCOVERED_REASONS[id] ?? 'no producer registered',
      };
    }
    const check =
      checkIndex.get(`${producer.surface}:${producer.checkId}`) ?? null;
    if (!check) {
      return {
        id,
        phase: meta.phase,
        requirement: meta.requirement,
        status: 'uncovered',
        checkId: producer.checkId,
        surface: producer.surface,
        summary: `producer registered (${producer.surface}:${producer.checkId}) but no such check ran on this receipt`,
      };
    }
    const support = (producer.requiredCheckIds ?? []).map(
      checkId =>
        checkIndex.get(`${producer.surface}:${checkId}`) ?? {
          id: checkId,
          status: 'blocked',
          summary: 'required supporting check did not run',
          failureClass: 'harness',
        }
    );
    const all = [check, ...support];
    const blocking =
      all.find(row => row.status === 'failed') ??
      all.find(row => row.status !== 'passed');
    return {
      id,
      phase: meta.phase,
      requirement: meta.requirement,
      status: blocking?.status ?? check.status,
      checkId: producer.checkId,
      surface: producer.surface,
      summary:
        blocking && blocking !== check
          ? `${blocking.id}: ${blocking.summary}`
          : (check.summary ?? ''),
      evidence: check.evidence ?? null,
      failureClass: blocking?.failureClass ?? check.failureClass ?? null,
      supportingChecks: support.map(row => ({
        id: row.id,
        status: row.status,
        evidence: row.evidence ?? null,
      })),
    };
  });
  const counts = { total: cases.length };
  for (const status of CASE_STATUSES) {
    counts[status] = cases.filter(c => c.status === status).length;
  }
  // Unknown statuses (schema drift) are surfaced, never folded away.
  counts.other =
    cases.length -
    CASE_STATUSES.reduce((sum, status) => sum + counts[status], 0);
  return {
    registry: 'jovie.prod-cone-cases/v1',
    total: counts.total,
    counts,
    cases,
  };
}

/**
 * One-line fixed-denominator summary for the run log.
 * @param {ReturnType<typeof coneScoreboard>} scoreboard
 */
export function formatConeScoreboardLine(scoreboard) {
  const { counts } = scoreboard;
  return `cone: ${counts.passed}/${counts.total} passed, ${counts.failed} failed, ${counts.blocked} blocked, ${counts.uncovered} uncovered (fixed JOV-6920 denominator)`;
}
