import 'server-only';

import { and, sql as drizzleSql, eq, gte } from 'drizzle-orm';
import { realJourneyJ } from '@/lib/acquisition/synthetic-traffic';
import { db } from '@/lib/db';
import { serverAnalyticsEvents } from '@/lib/db/schema/analytics';
import { trackServerEvent } from '@/lib/server-analytics';
import type { AccountMetricCohort } from '@/lib/utils/email';
import {
  buildDelightReport,
  type DelightDistribution,
  type DelightInput,
  type DelightReport,
} from './golden-path-delight';
import { readSetupOutcomes, type SetupCounts } from './setup-outcomes';
import {
  FUNNEL_BOTTLENECK_MIN_SAMPLE,
  isSignupFunnelStep,
  normalizeFunnelTimingMs,
  normalizeSignupFunnelReason,
  SIGNUP_FUNNEL_CONTRACT_VERSION,
  SIGNUP_FUNNEL_IDS,
  SIGNUP_FUNNEL_STEPS,
  type SignupFunnelId,
  type SignupFunnelStepInput,
} from './signup-funnel';

/**
 * Record one signup funnel step in the first-party server analytics store.
 * Never throws: funnel telemetry must not break the product path it measures.
 */
export async function recordFunnelStep<F extends SignupFunnelId>(
  input: SignupFunnelStepInput<F>
): Promise<void> {
  if (!isSignupFunnelStep(input.funnel, input.step)) return;
  try {
    await trackServerEvent('funnel_step', {
      funnel_id: input.funnel,
      step: input.step,
      outcome: input.outcome ?? 'reached',
      surface: input.surface ?? 'server',
      reason:
        input.outcome && input.outcome !== 'reached'
          ? normalizeSignupFunnelReason(input.reason)
          : undefined,
      cohort: input.cohort ?? 'unattributed',
      step_ms: normalizeFunnelTimingMs(input.stepMs),
      entry_ms: normalizeFunnelTimingMs(input.entryMs),
      ...(input.funnel === 'fan_subscribe' && input.step === 'confirmed'
        ? { device: input.device, in_app_browser: input.inAppBrowser }
        : {}),
    });
  } catch {
    // trackServerEvent reports its own failures to Sentry.
  }
}

// ---------------------------------------------------------------------------
// Summer aggregate
// ---------------------------------------------------------------------------

export const SUMMER_FUNNEL_CONTRACT_VERSION = 'summer-funnel/v2';

/**
 * A step needs this many events at the previous step before its conversion
 * can be called the bottleneck. Below it, noise dominates.
 */
export { FUNNEL_BOTTLENECK_MIN_SAMPLE };

export type FunnelWindowKey = '24h' | '7d';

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

export interface FunnelStepReport {
  readonly step: string;
  readonly count: number;
  /** Median ms since the previous step (7d window only). Null without data. */
  readonly stepMsP50: number | null;
  /** 95th percentile ms since the previous step (7d window only). */
  readonly stepMsP95: number | null;
  readonly stepMsSamples: number;
  /** count / previous step count, 0..1+ rounded to 4dp. Null on step 1. */
  readonly conversionFromPrevious: number | null;
  readonly errors: number;
  readonly dropped: number;
  readonly topReasons: ReadonlyArray<{
    readonly reason: string;
    readonly count: number;
  }>;
}

export interface FunnelReport {
  readonly funnelId: SignupFunnelId;
  readonly steps: readonly FunnelStepReport[];
  /** Last step count / first step count. Null when step 1 has no events. */
  readonly overallConversion: number | null;
  readonly bottleneck:
    | {
        readonly step: string;
        readonly previousStep: string;
        readonly conversionFromPrevious: number;
      }
    | {
        readonly step: null;
        readonly reason: 'no_data' | 'insufficient_sample';
      };
}

export interface FunnelWindowReport {
  readonly window: FunnelWindowKey;
  readonly since: string;
  readonly funnels: readonly FunnelReport[];
}

export interface SummerFunnelResponse {
  readonly contractVersion: typeof SUMMER_FUNNEL_CONTRACT_VERSION;
  readonly eventContract: typeof SIGNUP_FUNNEL_CONTRACT_VERSION;
  readonly observedAt: string;
  readonly unit: 'events';
  /** Customer-only view used for business reporting. */
  readonly metricScope: 'customer_only';
  readonly windows: Readonly<Record<FunnelWindowKey, FunnelWindowReport>>;
  /** All events, including historical events without a cohort tag. */
  readonly rawWindows: Readonly<Record<FunnelWindowKey, FunnelWindowReport>>;
  /** Operational dogfood/QA events, kept outside customer metrics. */
  readonly syntheticHealth: Readonly<{
    windows: Readonly<Record<FunnelWindowKey, FunnelWindowReport>>;
  }>;
  /** Events that cannot safely be classified as customer or synthetic. */
  readonly unattributed: Readonly<{
    windows: Readonly<Record<FunnelWindowKey, FunnelWindowReport>>;
  }>;
  /**
   * Golden-path delight and continuity (7d, journey-keyed): time-to-wow, wow
   * reach, turns before wow, and the metrics still uninstrumented.
   */
  readonly delight?: DelightReport;
  readonly setupOutcomes?: Awaited<ReturnType<typeof readSetupOutcomes>>;
}

const ratio = (numerator: number, denominator: number): number | null =>
  denominator > 0
    ? Math.round((numerator / denominator) * 10_000) / 10_000
    : null;

function buildFunnelReport(
  funnelId: SignupFunnelId,
  rows: readonly FunnelAggregateRow[],
  pick: (row: FunnelAggregateRow) => number,
  timings: readonly FunnelTimingRow[] = []
): FunnelReport {
  const funnelRows = rows.filter(row => row.funnelId === funnelId);
  const steps = SIGNUP_FUNNEL_STEPS[funnelId].map(
    (step, index, allSteps): FunnelStepReport & { previous: number | null } => {
      const stepRows = funnelRows.filter(row => row.step === step);
      const sum = (outcome: string) =>
        stepRows
          .filter(row => (row.outcome ?? 'reached') === outcome)
          .reduce((total, row) => total + pick(row), 0);
      const count = sum('reached');
      const reasons = new Map<string, number>();
      for (const row of stepRows) {
        if ((row.outcome ?? 'reached') === 'reached' || !row.reason) continue;
        reasons.set(row.reason, (reasons.get(row.reason) ?? 0) + pick(row));
      }
      const previousStep = index > 0 ? allSteps[index - 1] : null;
      const previous =
        previousStep === null
          ? null
          : funnelRows
              .filter(
                row =>
                  row.step === previousStep &&
                  (row.outcome ?? 'reached') === 'reached'
              )
              .reduce((total, row) => total + pick(row), 0);
      const timing = timings.find(
        row => row.funnelId === funnelId && row.step === step
      );
      return {
        step,
        count,
        stepMsP50: timing?.p50Ms ?? null,
        stepMsP95: timing?.p95Ms ?? null,
        stepMsSamples: timing?.samples ?? 0,
        previous,
        conversionFromPrevious:
          previous === null ? null : ratio(count, previous),
        errors: sum('error'),
        dropped: sum('dropped'),
        topReasons: [...reasons.entries()]
          .filter(([, reasonCount]) => reasonCount > 0)
          .sort((left, right) => right[1] - left[1])
          .slice(0, 5)
          .map(([reason, reasonCount]) => ({ reason, count: reasonCount })),
      };
    }
  );

  const first = steps[0]?.count ?? 0;
  const last =
    (funnelId === 'artist_signup'
      ? steps.find(s => s.step === 'first_value')
      : steps.at(-1)
    )?.count ?? 0;
  const candidates = steps.filter(
    step =>
      step.step !== 'show_asked' &&
      step.previous !== null &&
      step.previous >= FUNNEL_BOTTLENECK_MIN_SAMPLE &&
      step.conversionFromPrevious !== null
  );
  const worst = candidates.reduce<(typeof steps)[number] | null>(
    (lowest, step) =>
      lowest === null ||
      (step.conversionFromPrevious ?? 1) < (lowest.conversionFromPrevious ?? 1)
        ? step
        : lowest,
    null
  );
  const worstIndex = worst ? steps.indexOf(worst) : -1;

  return {
    funnelId,
    steps: steps.map(({ previous: _previous, ...step }) => step),
    overallConversion: ratio(last, first),
    bottleneck:
      worst && worstIndex > 0 && worst.conversionFromPrevious !== null
        ? {
            step: worst.step,
            previousStep: steps[worstIndex - 1].step,
            conversionFromPrevious: worst.conversionFromPrevious,
          }
        : {
            step: null,
            reason: funnelRows.length === 0 ? 'no_data' : 'insufficient_sample',
          },
  };
}

/** Pure: turn grouped rows into the Summer response. Exported for tests. */
export function buildSummerFunnelResponse(
  rows: readonly FunnelAggregateRow[],
  now: Date,
  timingRows: readonly FunnelTimingRow[] = [],
  delightInput?: DelightInput
): SummerFunnelResponse {
  const buildWindows = (
    selectedRows: readonly FunnelAggregateRow[],
    timings: readonly FunnelTimingRow[]
  ): Readonly<Record<FunnelWindowKey, FunnelWindowReport>> => {
    const buildWindow = (
      window: FunnelWindowKey,
      hours: number,
      pick: (row: FunnelAggregateRow) => number
    ): FunnelWindowReport => ({
      window,
      since: new Date(now.getTime() - hours * 3_600_000).toISOString(),
      funnels: SIGNUP_FUNNEL_IDS.map(funnelId =>
        buildFunnelReport(
          funnelId,
          selectedRows,
          pick,
          window === '7d' ? timings : []
        )
      ),
    });
    return {
      '24h': buildWindow('24h', 24, row => row.count24h),
      '7d': buildWindow('7d', 24 * 7, row => row.count7d),
    };
  };
  const timingsFor = (cohort: AccountMetricCohort) =>
    timingRows.filter(row => (row.cohort ?? 'unattributed') === cohort);
  const rowsFor = (cohort: AccountMetricCohort) =>
    rows.filter(row => (row.cohort ?? 'unattributed') === cohort);
  const windows = buildWindows(rowsFor('customer'), timingsFor('customer'));

  return {
    contractVersion: SUMMER_FUNNEL_CONTRACT_VERSION,
    eventContract: SIGNUP_FUNNEL_CONTRACT_VERSION,
    observedAt: now.toISOString(),
    unit: 'events',
    metricScope: 'customer_only',
    windows,
    rawWindows: buildWindows(rows, timingRows),
    syntheticHealth: {
      windows: buildWindows(rowsFor('synthetic'), timingsFor('synthetic')),
    },
    unattributed: {
      windows: buildWindows(
        rowsFor('unattributed'),
        timingsFor('unattributed')
      ),
    },
    ...(delightInput ? { delight: buildDelightReport(delightInput) } : {}),
  };
}

interface DistributionRow {
  readonly samples: number | string | null;
  readonly p50: number | string | null;
  readonly p95: number | string | null;
}

function toDistribution(
  row: DistributionRow | undefined
): DelightDistribution | null {
  if (!row) return null;
  const num = (value: number | string | null) =>
    value === null ? null : Math.round(Number(value) * 10) / 10;
  return {
    samples: Number(row.samples) || 0,
    p50: num(row.p50),
    p95: num(row.p95),
  };
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/**
 * Journey-keyed delight inputs over the 7d window. Never throws: a failed read
 * leaves the metric null (reported as insufficient sample), not the funnel.
 */
export async function getDelightInput(since: Date): Promise<DelightInput> {
  const empty: DelightInput = {
    timeToWowSeconds: null,
    timeToFirstDashboardSeconds: null,
    wowReach: null,
    turnsBeforeWow: null,
  };
  try {
    const [wowResult, turnsResult, firstDashboardResult] = await Promise.all([
      db.execute(drizzleSql`
        WITH journeys AS (
          SELECT s.acquisition_id,
                 min(s.occurred_at) FILTER (WHERE s.stage = 'start') AS started_at,
                 min(s.occurred_at) FILTER (WHERE s.stage = 'catalog-preview') AS wow_at
          FROM acquisition_journey_stages s
          INNER JOIN acquisition_journeys j ON j.id = s.acquisition_id
          WHERE s.stage IN ('start', 'catalog-preview')
            AND s.occurred_at >= ${since}
            AND j.consent_revoked_at IS NULL
            AND ${realJourneyJ()}
          GROUP BY s.acquisition_id
        ), timed AS (
          SELECT extract(epoch FROM wow_at - started_at) AS seconds
          FROM journeys
          WHERE started_at IS NOT NULL AND wow_at IS NOT NULL AND wow_at >= started_at
        )
        SELECT
          (SELECT count(*) FROM journeys WHERE started_at IS NOT NULL)::int AS started,
          (SELECT count(*) FROM journeys WHERE started_at IS NOT NULL AND wow_at IS NOT NULL)::int AS reached,
          (SELECT count(*) FROM timed)::int AS samples,
          (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) FROM timed) AS p50,
          (SELECT percentile_cont(0.95) WITHIN GROUP (ORDER BY seconds) FROM timed) AS p95
      `),
      db.execute(drizzleSql`
        WITH sessions AS (
          SELECT GREATEST(max((${serverAnalyticsEvents.properties}->>'turn_index')::int), 1) AS turns
          FROM ${serverAnalyticsEvents}
          WHERE ${serverAnalyticsEvents.eventName} = 'onboarding_reply'
            AND ${serverAnalyticsEvents.occurredAt} >= ${since}
            AND ${serverAnalyticsEvents.properties}->>'turn_index' ~ '^[0-9]+$'
          GROUP BY ${serverAnalyticsEvents.properties}->>'session_id'
        )
        SELECT count(*)::int AS samples,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY turns) AS p50,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY turns) AS p95
        FROM sessions
      `),
      db.execute(drizzleSql`
        WITH loads AS (
          SELECT (${serverAnalyticsEvents.properties}->>'duration_ms')::numeric / 1000 AS seconds
          FROM ${serverAnalyticsEvents}
          WHERE ${serverAnalyticsEvents.eventName} = 'first_dashboard_ready'
            AND ${serverAnalyticsEvents.occurredAt} >= ${since}
            AND ${serverAnalyticsEvents.properties}->>'outcome' = 'reached'
            AND ${serverAnalyticsEvents.properties}->>'cohort' = 'customer'
            AND ${serverAnalyticsEvents.properties}->>'duration_ms' ~ '^[0-9]+$'
        )
        SELECT count(*)::int AS samples,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS p50,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY seconds) AS p95
        FROM loads
      `),
    ]);
    const wow = rowsOf<
      DistributionRow & { started: number | string; reached: number | string }
    >(wowResult)[0];
    return {
      timeToWowSeconds: toDistribution(wow),
      wowReach: wow
        ? {
            started: Number(wow.started) || 0,
            reached: Number(wow.reached) || 0,
          }
        : null,
      turnsBeforeWow: toDistribution(rowsOf<DistributionRow>(turnsResult)[0]),
      timeToFirstDashboardSeconds: toDistribution(
        rowsOf<DistributionRow>(firstDashboardResult)[0]
      ),
    };
  } catch {
    return empty;
  }
}

/** One grouped scan over the 7d window; 24h is a filtered count of it. */
export async function getSummerFunnel(
  now = new Date()
): Promise<SummerFunnelResponse> {
  const since7d = new Date(now.getTime() - 7 * 24 * 3_600_000);
  const since24h = new Date(now.getTime() - 24 * 3_600_000);
  const props = serverAnalyticsEvents.properties;
  const funnelId = drizzleSql<string | null>`${props}->>'funnel_id'`;
  const step = drizzleSql<string | null>`${props}->>'step'`;
  const outcome = drizzleSql<string | null>`${props}->>'outcome'`;
  const reason = drizzleSql<string | null>`${props}->>'reason'`;
  const cohort = drizzleSql<AccountMetricCohort | null>`${props}->>'cohort'`;

  const rows = await db
    .select({
      funnelId,
      step,
      outcome,
      reason,
      cohort,
      count24h: drizzleSql<number>`(count(*) filter (where ${serverAnalyticsEvents.occurredAt} >= ${since24h}))::int`,
      count7d: drizzleSql<number>`count(*)::int`,
    })
    .from(serverAnalyticsEvents)
    .where(
      and(
        eq(serverAnalyticsEvents.eventName, 'funnel_step'),
        gte(serverAnalyticsEvents.occurredAt, since7d)
      )
    )
    .groupBy(funnelId, step, outcome, reason, cohort);

  const stepMs = drizzleSql`(${props}->>'step_ms')::numeric`;
  const timingRows = await db
    .select({
      funnelId,
      step,
      cohort,
      samples: drizzleSql<number>`count(*)::int`,
      p50Ms: drizzleSql<
        number | null
      >`percentile_cont(0.5) within group (order by ${stepMs})`,
      p95Ms: drizzleSql<
        number | null
      >`percentile_cont(0.95) within group (order by ${stepMs})`,
    })
    .from(serverAnalyticsEvents)
    .where(
      and(
        eq(serverAnalyticsEvents.eventName, 'funnel_step'),
        gte(serverAnalyticsEvents.occurredAt, since7d),
        drizzleSql`${props} ? 'step_ms'`
      )
    )
    .groupBy(funnelId, step, cohort);

  const toMs = (value: number | string | null) =>
    value === null ? null : Math.round(Number(value));
  const [delightInput, setupOutcomes] = await Promise.all([
    getDelightInput(since7d),
    readSetupOutcomes(
      now,
      async query => rowsOf<SetupCounts>(await db.execute(query))[0]
    ),
  ]);
  const report = buildSummerFunnelResponse(
    rows.map(row => ({
      ...row,
      count24h: Number(row.count24h) || 0,
      count7d: Number(row.count7d) || 0,
    })),
    now,
    timingRows.map(row => ({
      ...row,
      samples: Number(row.samples) || 0,
      p50Ms: toMs(row.p50Ms),
      p95Ms: toMs(row.p95Ms),
    })),
    delightInput
  );
  return setupOutcomes ? { ...report, setupOutcomes } : report;
}
