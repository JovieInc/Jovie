/**
 * Signup funnel contract (signup-funnel/v2).
 *
 * One stable id per funnel and one ordered step list per funnel, shared by the
 * client beacon, the server recorder, and the Summer aggregate. Steps follow
 * the real product order: the artist path is chat-first, so auth happens after
 * qualification, not before onboarding.
 *
 * Events carry no identifiers at all: no user id, profile id, handle, email,
 * or URL. A server-derived reporting cohort is allowed so customer-only
 * metrics can exclude synthetic principals without persisting identity.
 * Counts are event counts, not unique visitors.
 */

import type { AccountMetricCohort } from '@/lib/utils/email';

export const SIGNUP_FUNNEL_CONTRACT_VERSION = 'signup-funnel/v2';
export const FUNNEL_BOTTLENECK_MIN_SAMPLE = 20;
export interface FunnelAggregateRow {
  readonly cohort?: AccountMetricCohort | null;
  readonly funnelId: string | null;
  readonly step: string | null;
  readonly outcome: string | null;
  readonly reason: string | null;
  readonly count24h: number;
  readonly count7d: number;
}

/** 7d time-from-previous-step distribution for one funnel step and cohort. */
export interface FunnelTimingRow {
  readonly cohort?: AccountMetricCohort | null;
  readonly funnelId: string | null;
  readonly step: string | null;
  readonly samples: number;
  readonly p50Ms: number | null;
  readonly p95Ms: number | null;
}
export const FAN_OPEN_KINDS = [
  'sheet',
  'automatic',
  'inline',
  'release',
] as const;
export type FanOpenKind = (typeof FAN_OPEN_KINDS)[number];

export const SIGNUP_FUNNEL_STEPS = {
  /** Fan lands on a public profile and asks for updates from the artist. */
  fan_subscribe: [
    'profile_view',
    'cta_click',
    'contact_submitted',
    'subscribed',
    'confirmed',
  ],
  /** Artist lands, starts the chat onboarding, signs up, and claims. */
  artist_signup: [
    'landing_view',
    'cta_click',
    'onboarding_started',
    'chat_started',
    'catalog_preview',
    'address_shown',
    'chat_completed',
    'qualified',
    'save_shown',
    'auth_start',
    'auth_success',
    'claim_complete',
    'page_shown',
    'first_value',
    'show_asked',
  ],
} as const;

export type SignupFunnelId = keyof typeof SIGNUP_FUNNEL_STEPS;
export type SignupFunnelStep<F extends SignupFunnelId = SignupFunnelId> =
  (typeof SIGNUP_FUNNEL_STEPS)[F][number];

export const SIGNUP_FUNNEL_IDS = Object.keys(
  SIGNUP_FUNNEL_STEPS
) as SignupFunnelId[];

export const SIGNUP_FUNNEL_ALL_STEPS: readonly string[] = [
  ...new Set(Object.values(SIGNUP_FUNNEL_STEPS).flat()),
];

/**
 * `reached` counts toward the step. `error` is a failed attempt at the step.
 * `dropped` means leaving the usual path, not necessarily leaving Jovie.
 */
export const SIGNUP_FUNNEL_OUTCOMES = ['reached', 'error', 'dropped'] as const;
export type SignupFunnelOutcome = (typeof SIGNUP_FUNNEL_OUTCOMES)[number];

/** Where the step happened. Coarse surfaces only, never a path or handle. */
export const SIGNUP_FUNNEL_SURFACES = [
  'homepage',
  'profile',
  'profile_claim',
  'release',
  'signup',
  'onboarding',
  'dashboard',
  'server',
] as const;
export type SignupFunnelSurface = (typeof SIGNUP_FUNNEL_SURFACES)[number];

/** Short machine reason for error/dropped outcomes. */
export const SIGNUP_FUNNEL_REASON_PATTERN = /^[a-z0-9_]{1,48}$/;

export interface SignupFunnelStepInput<
  F extends SignupFunnelId = SignupFunnelId,
> {
  readonly funnel: F;
  readonly step: SignupFunnelStep<F>;
  readonly outcome?: SignupFunnelOutcome;
  readonly surface?: SignupFunnelSurface;
  readonly reason?: string;
  /** Server-derived metric cohort. Browser beacons are always unattributed. */
  readonly cohort?: AccountMetricCohort;
  readonly device?: 'iPhone' | 'Android' | 'other';
  readonly inAppBrowser?: boolean;
  /** Milliseconds since the previous funnel step in this browser session. */
  readonly stepMs?: number;
  /** Milliseconds since the first funnel step in this browser session. */
  readonly entryMs?: number;
}

/** A timing beyond one hour is a stale session, not a step duration. */
export const SIGNUP_FUNNEL_MAX_TIMING_MS = 3_600_000;

/** Keep only a sane non-negative integer duration; drop everything else. */
export function normalizeFunnelTimingMs(
  value: number | null | undefined
): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return rounded >= 0 && rounded <= SIGNUP_FUNNEL_MAX_TIMING_MS
    ? rounded
    : undefined;
}

export function isSignupFunnelStep(
  funnel: SignupFunnelId,
  step: string
): boolean {
  return (SIGNUP_FUNNEL_STEPS[funnel] as readonly string[]).includes(step);
}

/** Drop anything that is not a short machine token. */
export function normalizeSignupFunnelReason(
  reason: string | null | undefined
): string | undefined {
  if (typeof reason !== 'string') return undefined;
  const normalized = reason.trim().toLowerCase().replaceAll('-', '_');
  return SIGNUP_FUNNEL_REASON_PATTERN.test(normalized) ? normalized : 'other';
}
