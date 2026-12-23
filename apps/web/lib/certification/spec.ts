import type {
  ProdGoldenPathLedger,
  ProdGoldenPathSurfaceId,
  ProdGoldenPathSurfaceRecord,
} from '@/lib/ovie/certifications/prod-golden-path-ledger';
import {
  type ProdGoldenPathCheckRun,
  surfaceCheckWindows,
} from '@/lib/ovie/certifications/prod-golden-path-window';

/**
 * Certification specs (JOV-17789, parent JOV-17787). Every door names its
 * steps (check ids from `scripts/lib/prod-cert*.mjs`), a tier and its bars;
 * {@link certificationVerdict} turns the production golden-path ledger into
 * one binary verdict per door. Fail and inconclusive are both not certified,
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

/** Real-request outcomes on the door's routes; absent until traffic exists. */
export interface CertificationTraffic {
  readonly requests: number;
  readonly serverErrors: number;
}

export interface CertificationStepResult {
  readonly step: string;
  readonly outcome: CertificationOutcome;
  readonly runs: number;
  readonly passes: number;
  readonly p95Ms: number | null;
  readonly budgetMs: number | null;
  readonly reason: string | null;
}

export interface CertificationMetric {
  readonly id: 'success' | 'p95' | 'bad_calls' | 'stranger';
  readonly outcome: CertificationOutcome;
  /** A non-gating metric is reported but never decides the verdict. */
  readonly gating: boolean;
  readonly reasons: readonly string[];
}

export interface CertificationVerdict {
  readonly capabilityId: string;
  readonly surface: ProdGoldenPathSurfaceId | null;
  readonly outcome: CertificationOutcome;
  readonly certified: boolean;
  readonly reasons: readonly string[];
  readonly metrics: readonly CertificationMetric[];
  readonly steps: readonly CertificationStepResult[];
  readonly badCallRate: number | null;
}

const SEVERITY: Record<CertificationOutcome, number> = {
  pass: 0,
  inconclusive: 1,
  fail: 2,
};

function worst(
  outcomes: readonly CertificationOutcome[]
): CertificationOutcome {
  return outcomes.reduce<CertificationOutcome>(
    (acc, o) => (SEVERITY[o] > SEVERITY[acc] ? o : acc),
    'pass'
  );
}

/** Nearest-rank p95. */
export function p95(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

function short(sha: string): string {
  return sha.slice(0, 8);
}

/**
 * Success over the last `window` runs AND the last `streak` runs green. A red
 * latest run resets the streak and fails at once; too many misses to ever
 * reach `minPasses` fails; otherwise an incomplete window is inconclusive.
 */
export function stepSuccess(
  runs: readonly ProdGoldenPathCheckRun[],
  bars: Pick<CertificationBars, 'window' | 'minPasses' | 'streak'>
): { outcome: CertificationOutcome; passes: number; reason: string | null } {
  const window = runs.slice(-bars.window);
  const passes = window.filter(r => r.status === 'passed').length;
  const misses = window.length - passes;
  const latest = window.at(-1);
  if (!latest) return { outcome: 'inconclusive', passes, reason: 'never ran' };
  if (latest.status !== 'passed') {
    return {
      outcome: 'fail',
      passes,
      reason: `${latest.status} on ${short(latest.sha)} (streak reset)`,
    };
  }
  if (misses > bars.window - bars.minPasses) {
    return {
      outcome: 'fail',
      passes,
      reason: `${passes}/${window.length} passed, needs ${bars.minPasses}/${bars.window}`,
    };
  }
  if (window.length < bars.window) {
    return {
      outcome: 'inconclusive',
      passes,
      reason: `${window.length} of ${bars.window} runs`,
    };
  }
  const tail = window.slice(-bars.streak);
  if (tail.some(r => r.status !== 'passed')) {
    return {
      outcome: 'fail',
      passes,
      reason: `last ${bars.streak} runs are not all green`,
    };
  }
  return { outcome: 'pass', passes, reason: null };
}

/** Spec bars, tightened by whatever the ledger says this door already earned. */
export function effectiveBars(
  bars: CertificationBars,
  earned: CertificationRatchetedBars | null | undefined
): CertificationBars {
  if (!earned) return bars;
  const p95BudgetMs: Record<string, number> = { ...bars.p95BudgetMs };
  for (const [step, budget] of Object.entries(earned.p95BudgetMs)) {
    if (step in p95BudgetMs) {
      p95BudgetMs[step] = Math.min(p95BudgetMs[step], budget);
    }
  }
  return {
    ...bars,
    p95BudgetMs,
    badCallRateMax: Math.min(bars.badCallRateMax, earned.badCallRateMax),
  };
}

function stepResult(
  step: string,
  runs: readonly ProdGoldenPathCheckRun[],
  bars: CertificationBars
): CertificationStepResult {
  const window = runs.slice(-bars.window);
  const success = stepSuccess(window, bars);
  const budgetMs = bars.p95BudgetMs[step] ?? null;
  return {
    step,
    outcome: success.outcome,
    runs: window.length,
    passes: success.passes,
    p95Ms: p95(
      window.filter(r => r.status === 'passed').map(r => r.durationMs)
    ),
    budgetMs,
    reason: success.reason,
  };
}

function p95Metric(
  steps: readonly CertificationStepResult[]
): CertificationMetric {
  const budgeted = steps.filter(s => s.budgetMs !== null);
  const outcomes: CertificationOutcome[] = [];
  const reasons: string[] = [];
  for (const s of budgeted) {
    if (s.p95Ms === null) {
      outcomes.push('inconclusive');
      reasons.push(`${s.step} p95 has no passed runs`);
    } else if (s.p95Ms > (s.budgetMs as number)) {
      outcomes.push('fail');
      reasons.push(`${s.step} p95 ${s.p95Ms} ms > ${s.budgetMs} ms`);
    } else {
      outcomes.push('pass');
    }
  }
  return { id: 'p95', outcome: worst(outcomes), gating: true, reasons };
}

function badCallMetric(
  traffic: CertificationTraffic | null | undefined,
  bars: CertificationBars
): { metric: CertificationMetric; rate: number | null } {
  if (!traffic || traffic.requests <= 0) {
    return {
      metric: {
        id: 'bad_calls',
        outcome: 'inconclusive',
        gating: false,
        reasons: ['no real traffic yet'],
      },
      rate: null,
    };
  }
  const rate = traffic.serverErrors / traffic.requests;
  const over = rate >= bars.badCallRateMax;
  return {
    metric: {
      id: 'bad_calls',
      outcome: over ? 'fail' : 'pass',
      gating: true,
      reasons: over
        ? [
            `${traffic.serverErrors}/${traffic.requests} server errors (${(rate * 100).toFixed(1)}% >= ${bars.badCallRateMax * 100}%)`,
          ]
        : [],
    },
    rate,
  };
}

function strangerMetric(
  spec: CertificationSpec,
  windows: Readonly<Record<string, readonly ProdGoldenPathCheckRun[]>>
): CertificationMetric {
  if (spec.stranger.length === 0) {
    return {
      id: 'stranger',
      outcome: 'inconclusive',
      gating: false,
      reasons: [
        'account-only door; the stranger entry is certified by its entry door',
      ],
    };
  }
  const outcomes: CertificationOutcome[] = [];
  const reasons: string[] = [];
  for (const id of spec.stranger) {
    const latest = windows[id]?.at(-1);
    if (!latest) {
      outcomes.push('inconclusive');
      reasons.push(`${id} never walked as a stranger`);
    } else if (latest.status !== 'passed') {
      outcomes.push('fail');
      reasons.push(
        `${id} ${latest.status} as a stranger on ${short(latest.sha)}`
      );
    } else {
      outcomes.push('pass');
    }
  }
  return { id: 'stranger', outcome: worst(outcomes), gating: true, reasons };
}

function notCertified(
  capabilityId: string,
  surface: ProdGoldenPathSurfaceId | null,
  reason: string
): CertificationVerdict {
  return {
    capabilityId,
    surface,
    outcome: 'inconclusive',
    certified: false,
    reasons: [reason],
    metrics: [],
    steps: [],
    badCallRate: null,
  };
}

/** Verdict for one spec against its surface record. Pure. */
export function evaluateCertification(
  spec: CertificationSpec,
  record: ProdGoldenPathSurfaceRecord | undefined,
  traffic?: CertificationTraffic | null
): CertificationVerdict {
  if (!record) {
    return notCertified(
      spec.capabilityId,
      spec.surface,
      'never walked in production'
    );
  }
  const bars = effectiveBars(spec.bars, record.certifiedBars);
  const windows = surfaceCheckWindows(record);
  const steps = spec.steps.map(step =>
    stepResult(step, windows[step] ?? [], bars)
  );
  const success: CertificationMetric = {
    id: 'success',
    outcome: worst(steps.map(s => s.outcome)),
    gating: true,
    reasons: steps.flatMap(s => (s.reason ? [`${s.step}: ${s.reason}`] : [])),
  };
  const badCalls = badCallMetric(traffic, bars);
  const metrics = [
    success,
    p95Metric(steps),
    badCalls.metric,
    strangerMetric(spec, windows),
  ];
  const gating = metrics.filter(m => m.gating);
  const outcome = worst(gating.map(m => m.outcome));
  return {
    capabilityId: spec.capabilityId,
    surface: spec.surface,
    outcome,
    certified: outcome === 'pass',
    reasons: gating.flatMap(m => (m.outcome === 'pass' ? [] : m.reasons)),
    metrics,
    steps,
    badCallRate: badCalls.rate,
  };
}

/**
 * The resolver's read (JOV-17787 sub-issue 1): one binary verdict per door.
 * A missing ledger, an unknown capability or a door never walked is
 * inconclusive, and inconclusive is not certified.
 */
export function certificationVerdict(
  capabilityId: string,
  ledger: ProdGoldenPathLedger | null,
  options: { readonly traffic?: CertificationTraffic | null } = {}
): CertificationVerdict {
  const found = certificationSpec(capabilityId);
  if (!found) return notCertified(capabilityId, null, 'no certification spec');
  if (!ledger) {
    return notCertified(
      capabilityId,
      found.surface,
      'certification ledger unavailable'
    );
  }
  return evaluateCertification(
    found,
    ledger.surfaces[found.surface],
    options.traffic
  );
}

/**
 * Ratchet (as `canon/release-loop.json`): when a door certifies, each p95
 * budget moves to the measured p95 times {@link CERTIFICATION_RATCHET} and the
 * bad-call ceiling to the measured rate plus its margin, only when stricter.
 * Never loosens. Pure.
 */
export function ratchetCertificationBars(
  bars: CertificationBars,
  verdict: CertificationVerdict
): CertificationRatchetedBars {
  const p95BudgetMs: Record<string, number> = { ...bars.p95BudgetMs };
  for (const step of verdict.steps) {
    if (step.budgetMs === null || step.p95Ms === null) continue;
    const next = Math.ceil(step.p95Ms * CERTIFICATION_RATCHET.p95Factor);
    p95BudgetMs[step.step] = Math.min(step.budgetMs, next);
  }
  const badCallRateMax =
    verdict.badCallRate === null
      ? bars.badCallRateMax
      : Math.min(
          bars.badCallRateMax,
          Math.round(
            (verdict.badCallRate + CERTIFICATION_RATCHET.badCallMargin) * 10_000
          ) / 10_000
        );
  return { p95BudgetMs, badCallRateMax };
}

export function isCertificationRatchetedBars(
  value: unknown
): value is CertificationRatchetedBars {
  if (typeof value !== 'object' || value === null) return false;
  const bars = value as Record<string, unknown>;
  return (
    typeof bars.badCallRateMax === 'number' &&
    bars.badCallRateMax >= 0 &&
    typeof bars.p95BudgetMs === 'object' &&
    bars.p95BudgetMs !== null &&
    Object.values(bars.p95BudgetMs).every(
      v => typeof v === 'number' && Number.isFinite(v) && v > 0
    )
  );
}

/** One line per door for the dry run and logs. */
export function formatCertificationVerdict(
  verdict: CertificationVerdict
): string {
  const head = `${verdict.capabilityId}: ${verdict.certified ? 'CERTIFIED' : 'not certified'} (${verdict.outcome})`;
  return verdict.reasons.length === 0
    ? head
    : `${head}\n  - ${verdict.reasons.join('\n  - ')}`;
}
