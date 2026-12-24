import type { ProdGoldenPathSurfaceId } from './prod-golden-path-ledger';

/**
 * Certification specs (JOV-17789, parent JOV-17787). Every door names its
 * steps (check ids from `scripts/lib/prod-cert*.mjs`), a tier and its bars;
 * {@link certificationVerdict} turns the production golden-path ledger into
 * one binary verdict per door (math in \`./verdict\`). Fail and inconclusive are both not certified,
 * as `acceptable()` in `packages/jovie-cli/scripts/release-gate.mjs`.
 * Post-deploy evidence only; this is never a PR check.
 */

export type CertificationTier = 'core' | 'capability' | 'door';
export type CertificationOutcome = 'pass' | 'fail' | 'inconclusive';

export interface CertificationBars {
  /** Synthetic runs per step the success rate is measured over. */
  readonly window: number;
  /** Passes required inside a full window. */
  readonly minPasses: number;
  /** The latest runs that must all be green. */
  readonly streak: number;
  /** p95 duration budget per step id, over the step's passed runs. */
  readonly p95BudgetMs: Readonly<Record<string, number>>;
  /** Max share of server errors over the last {@link badCallWindow} real requests. */
  readonly badCallRateMax: number;
  readonly badCallWindow: number;
}

/** Bars a certified door earned; they only ever tighten (see ratchet). */
export interface CertificationRatchetedBars {
  readonly p95BudgetMs: Readonly<Record<string, number>>;
  readonly badCallRateMax: number;
}

export interface CertificationSpec {
  readonly capabilityId: string;
  readonly surface: ProdGoldenPathSurfaceId;
  readonly tier: CertificationTier;
  readonly steps: readonly string[];
  /** Checks walked as a stranger with no bypass token; empty for account-only doors. */
  readonly stranger: readonly string[];
  readonly bars: CertificationBars;
}

export const DEFAULT_CERTIFICATION_BARS = {
  window: 20,
  minPasses: 19,
  streak: 3,
  p95BudgetMs: {},
  badCallRateMax: 0.01,
  badCallWindow: 200,
} as const satisfies CertificationBars;

/** Ratchet step: a certified p95 becomes the budget at this factor, if stricter. */
export const CERTIFICATION_RATCHET = {
  p95Factor: 1.25,
  badCallMargin: 0.005,
} as const;

function spec(
  surface: ProdGoldenPathSurfaceId,
  tier: CertificationTier,
  steps: readonly string[],
  stranger: readonly string[] = [],
  p95BudgetMs: Readonly<Record<string, number>> = {}
): CertificationSpec {
  return {
    capabilityId: `golden-path-${surface}`,
    surface,
    tier,
    steps,
    stranger,
    bars: { ...DEFAULT_CERTIFICATION_BARS, p95BudgetMs },
  };
}

/** The eight Golden Path doors, in launch order. */
export const CERTIFICATION_SPECS: readonly CertificationSpec[] = [
  spec(
    'landing',
    'door',
    ['landing-renders', 'stranger-homepage-signup-entry'],
    ['stranger-homepage-signup-entry']
  ),
  spec(
    'signup-signin',
    'core',
    [
      'signin-form-renders',
      'signup-renders',
      'returning-user-email-otp',
      'new-user-email-otp',
      'new-user-email-delivery',
    ],
    ['signup-renders'],
    { 'returning-user-email-otp': 2_500 }
  ),
  spec(
    'claim',
    'door',
    [
      'claim-renders',
      'claim-param-renders',
      'start-renders',
      'taken-handle-rejected',
      'free-handle-accepted',
      'claimed-profile-owned',
      'start-chat-first-reply',
      'golden-path-preview-has-release',
    ],
    ['start-renders']
  ),
  spec('onboarding', 'core', [
    'dashboard-first-value',
    'fresh-user-onboarding-first-value',
    'cone-activation-immediate-value',
    'cone-activation-visible-path',
    'cone-activation-no-dead-end',
    'cone-activation-continue-without-rescue',
  ]),
  spec('chat', 'capability', ['composer-ready', 'first-reply'], [], {
    'first-reply': 2_000,
  }),
  spec('public-profile', 'door', [
    'profile-renders',
    'profile-og-image',
    'owned-profile-renders-publicly',
    'profile-edit-save-readback',
    'profile-links-save-readback',
  ]),
  spec('smartlink', 'door', [
    'release-link-resolves',
    'release-og-image',
    'click-analytics-capture',
  ]),
  spec(
    'checkout',
    'capability',
    [
      'stranger-paid-cta-reaches-signup',
      'checkout-entry-renders',
      'fresh-user-checkout-entry',
      'checkout-live-session-no-charge',
      'cone-checkout-success-truthful',
      'cone-checkout-cancel-truthful',
      'cone-checkout-failure-truthful',
      'cone-checkout-payment-is-authority',
      'cone-checkout-entitlement-agrees',
      'cone-checkout-retry-idempotent',
    ],
    ['stranger-paid-cta-reaches-signup'],
    { 'checkout-live-session-no-charge': 1_500 }
  ),
];

export function certificationSpec(
  capabilityId: string
): CertificationSpec | null {
  return CERTIFICATION_SPECS.find(s => s.capabilityId === capabilityId) ?? null;
}

export function certificationSpecForSurface(
  surface: ProdGoldenPathSurfaceId
): CertificationSpec | null {
  return CERTIFICATION_SPECS.find(s => s.surface === surface) ?? null;
}
