import 'server-only';

import { getAdminMercuryMetrics } from '@/lib/admin/mercury-metrics';
import {
  computeFinancialMetrics,
  getAdminReliabilitySummary,
} from '@/lib/admin/overview';
import { getAdminSentryMetrics } from '@/lib/admin/sentry-metrics';
import { getAdminStripeOverviewMetrics } from '@/lib/admin/stripe-metrics';
import { checkDbHealth } from '@/lib/db';
import { getHudDeployments } from '@/lib/deployments/github';
import { env } from '@/lib/env-server';
import { getHermesDispatchAvailability } from '@/lib/hermes/dispatch';
import { ServerFetchTimeoutError } from '@/lib/http/server-fetch';
import { getHudAiOpsSummary } from '@/lib/hud/ai-ops';
import { getFactoryReadings } from '@/lib/hud/factory-band/readings.server';
import { getGbrainHealth } from '@/lib/hud/gbrain-health';
import { mapHermesEventsToAgentRunArtifacts } from '@/lib/hud/hermes-events';
import { getHermesEventsPayload } from '@/lib/hud/hermes-events-store';
import { buildHudMetricSources } from '@/lib/hud/source-trust';
import { getHudQuarantineMetrics } from '@/lib/testing/quarantine-ledger.server';
import { logger } from '@/lib/utils/logger';
import type { HudAccessMode, HudMetrics } from '@/types/hud';

function buildHudAgentRuns(): HudMetrics['agentRuns'] {
  const { events } = getHermesEventsPayload();
  return mapHermesEventsToAgentRunArtifacts(events);
}

function buildHudTestingMetrics(): HudMetrics['testing'] {
  const quarantine = getHudQuarantineMetrics();

  return {
    quarantine: {
      activeCount: quarantine.summary.activeCount,
      expiredCount: quarantine.summary.expiredCount,
      expiringSoonCount: quarantine.summary.expiringSoonCount,
      unitCount: quarantine.summary.unitCount,
      e2eCount: quarantine.summary.e2eCount,
      estimatedRetryAttemptsPerRun:
        quarantine.summary.estimatedRetryAttemptsPerRun,
      retryBudgetCap: quarantine.summary.retryBudgetCap,
      retryBudgetUsagePercent: quarantine.summary.retryBudgetUsagePercent,
      withinRetryBudget: quarantine.summary.withinRetryBudget,
      unitDefaultRetries: quarantine.retryBudget.unitDefaultRetries,
      quarantineUnitRetries: quarantine.retryBudget.quarantineUnitRetries,
      quarantineE2eRetries: quarantine.retryBudget.quarantineE2eRetries,
      isValid: quarantine.isValid,
      ledgerPath: quarantine.ledgerPath,
    },
  };
}
export interface BuildDegradedHudMetricsOptions {
  context?: string;
  timeoutMs?: number;
}

function normalizeIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed)
      ? new Date().toISOString()
      : new Date(parsed).toISOString();
  }
  return new Date().toISOString();
}

/**
 * Result of financial status calculation.
 */
interface FinancialStatus {
  runwayMonths: number | null;
  isDefaultAlive: boolean;
  defaultStatusDetail: string;
}

/**
 * Gets the service availability status string for a service.
 */
function getServiceStatus(
  name: string,
  isConfigured: boolean,
  isAvailable: boolean
): string | null {
  if (!isConfigured) return `${name} (not configured)`;
  if (!isAvailable) return `${name} (unavailable)`;
  return null;
}

/**
 * Calculates financial status from Stripe and Mercury metrics.
 */
function calculateFinancialStatus(
  stripeMetrics: Awaited<ReturnType<typeof getAdminStripeOverviewMetrics>>,
  mercuryMetrics: Awaited<ReturnType<typeof getAdminMercuryMetrics>>
): FinancialStatus {
  const canCalculate =
    stripeMetrics.isAvailable &&
    mercuryMetrics.isAvailable &&
    mercuryMetrics.burnRateAvailable === true;

  if (!canCalculate) {
    const mercuryStatus =
      mercuryMetrics.isAvailable && mercuryMetrics.burnRateAvailable === false
        ? 'Mercury transactions (degraded)'
        : getServiceStatus(
            'Mercury',
            mercuryMetrics.isConfigured,
            mercuryMetrics.isAvailable
          );
    const missingServices = [
      getServiceStatus(
        'Stripe',
        stripeMetrics.isConfigured,
        stripeMetrics.isAvailable
      ),
      mercuryStatus,
    ].filter((s): s is string => s !== null);

    return {
      runwayMonths: null,
      isDefaultAlive: false,
      defaultStatusDetail:
        missingServices.length > 0
          ? `Cannot calculate status: ${missingServices.join(', ')}`
          : 'Financial data sources unavailable.',
    };
  }

  return computeFinancialMetrics(
    stripeMetrics.mrrUsd,
    mercuryMetrics.burnRateUsd,
    mercuryMetrics.balanceUsd,
    stripeMetrics.mrrGrowth30dUsd
  );
}

export function buildDegradedHudMetrics(
  mode: HudAccessMode,
  options: BuildDegradedHudMetricsOptions = {}
): HudMetrics {
  const generatedAt = new Date();
  const fetchedAtIso = generatedAt.toISOString();
  const timeoutDetail =
    options.context != null
      ? `${options.context} timed out after ${options.timeoutMs ?? 'unknown'}ms`
      : 'HUD metrics request timed out';

  const branding = {
    startupName: env.HUD_STARTUP_NAME ?? 'Jovie',
    logoUrl: env.HUD_STARTUP_LOGO_URL ?? null,
  };

  const stripeMetrics = {
    mrrUsd: 0,
    activeSubscribers: 0,
    mrrUsd30dAgo: 0,
    mrrGrowth30dUsd: 0,
    isConfigured: true,
    isAvailable: false,
    excludedInternalSubscribers: 0,
    excludedInternalMrrUsd: 0,
    errorMessage: timeoutDetail,
  };

  const mercuryMetrics = {
    balanceUsd: 0,
    burnRateUsd: 0,
    burnWindowDays: 30,
    burnRateAvailable: false,
    isConfigured: true,
    isAvailable: false,
    defaultStatus: 'unknown' as const,
    errorMessage: timeoutDetail,
  };

  const sentryMetrics = {
    unresolvedIssues24h: 0,
    totalEvents24h: 0,
    impactedUsers24h: 0,
    criticalIssues24h: 0,
    topIssueTitle: null,
    topIssueShortId: null,
    isConfigured: true,
    isAvailable: false,
    errorMessage: timeoutDetail,
  };

  const operationsStatus: HudMetrics['operations'] = {
    status: 'degraded',
    dbLatencyMs: null,
    checkedAtIso: fetchedAtIso,
  };

  const deployments: HudMetrics['deployments'] = {
    availability: 'error',
    current: null,
    recent: [],
    errorMessage: timeoutDetail,
  };

  const dispatch = getHermesDispatchAvailability();

  return {
    accessMode: mode,
    branding,
    overview: {
      mrrUsd: 0,
      activeSubscribers: 0,
      balanceUsd: 0,
      burnRateUsd: 0,
      runwayMonths: null,
      defaultStatus: 'unknown',
      defaultStatusDetail:
        'Metrics temporarily unavailable due to upstream timeout.',
      financialDataAvailable: false,
      mrrAvailable: false,
    },
    operations: operationsStatus,
    reliability: {
      errorRatePercent: 0,
      reliabilityScorePercent: 0,
      p95LatencyMs: null,
      incidents24h: 0,
      lastIncidentAtIso: null,
      unresolvedSentryIssues24h: 0,
    },
    testing: buildHudTestingMetrics(),
    deployments,
    aiOps: {
      availability: 'error',
      generatedAtIso: fetchedAtIso,
      counts: {
        queued: 0,
        running: 0,
        blocked: 0,
        review: 0,
        done: 0,
        failed: 0,
        stale: 0,
      },
      dispatch,
      mergeQueue: {
        openAgentPrs: 0,
        openAgentPrThreshold: 10,
        pressure: 'normal',
      },
      runs: [],
      blockers: [],
      recommendations: [],
      sources: {
        github: {
          availability: 'error',
          configured: true,
          itemCount: 0,
          errorMessage: timeoutDetail,
        },
        linear: {
          availability: 'not_configured',
          configured: false,
          itemCount: 0,
        },
        sentry: {
          availability: 'not_configured',
          configured: false,
          itemCount: 0,
        },
        hermes: {
          availability: 'available',
          configured: true,
          itemCount: 0,
        },
        'hermes-air': {
          availability: 'not_configured',
          configured: false,
          itemCount: 0,
        },
        ci: {
          availability: 'error',
          configured: true,
          itemCount: 0,
          errorMessage: timeoutDetail,
        },
      },
      errorMessage: timeoutDetail,
    },
    sources: buildHudMetricSources({
      stripe: stripeMetrics,
      mercury: mercuryMetrics,
      sentry: sentryMetrics,
      operations: operationsStatus,
      deployments,
      fetchedAtIso,
      sentryOrgSlug: env.SENTRY_ORG_SLUG,
      githubOwner: env.HUD_GITHUB_OWNER,
      githubRepo: env.HUD_GITHUB_REPO,
    }),
    agentRuns: buildHudAgentRuns(),
    generatedAtIso: fetchedAtIso,
  };
}

async function fetchHudMetrics(mode: HudAccessMode): Promise<HudMetrics> {
  const requestedAt = new Date();

  const branding = {
    startupName: env.HUD_STARTUP_NAME ?? 'Jovie',
    logoUrl: env.HUD_STARTUP_LOGO_URL ?? null,
  };

  const [
    stripeMetrics,
    mercuryMetrics,
    reliabilitySummary,
    sentryMetrics,
    dbHealth,
    deployments,
    aiOps,
    gbrain,
    factory,
  ] = await Promise.all([
    getAdminStripeOverviewMetrics(),
    getAdminMercuryMetrics(),
    getAdminReliabilitySummary(),
    getAdminSentryMetrics(),
    checkDbHealth(),
    getHudDeployments(),
    getHudAiOpsSummary(requestedAt),
    getGbrainHealth(env.GBRAIN_HEALTH_URL),
    getFactoryReadings(mode),
  ]);

  // Stamp the payload after every producer resolves. Provider observations are
  // allowed to be newer than request start, but never newer than the aggregate
  // response that presents them.
  const generatedAt = new Date();

  const financialStatus = calculateFinancialStatus(
    stripeMetrics,
    mercuryMetrics
  );
  const financialDataAvailable =
    stripeMetrics.isAvailable &&
    mercuryMetrics.isAvailable &&
    mercuryMetrics.burnRateAvailable === true;

  const operationsStatus: HudMetrics['operations'] = {
    status: dbHealth.healthy ? 'ok' : 'degraded',
    dbLatencyMs: dbHealth.latency ?? null,
    checkedAtIso: generatedAt.toISOString(),
  };

  const lastIncidentAtIso = (() => {
    if (reliabilitySummary.lastIncidentAt instanceof Date) {
      return reliabilitySummary.lastIncidentAt.toISOString();
    }
    if (reliabilitySummary.lastIncidentAt != null) {
      return normalizeIso(reliabilitySummary.lastIncidentAt);
    }
    return null;
  })();

  const fetchedAtIso = generatedAt.toISOString();
  const sources = buildHudMetricSources({
    stripe: stripeMetrics,
    mercury: mercuryMetrics,
    sentry: sentryMetrics,
    operations: {
      status: dbHealth.healthy ? 'ok' : 'degraded',
      dbLatencyMs: dbHealth.latency ?? null,
      checkedAtIso: fetchedAtIso,
    },
    deployments,
    fetchedAtIso,
    sentryOrgSlug: env.SENTRY_ORG_SLUG,
    githubOwner: env.HUD_GITHUB_OWNER,
    githubRepo: env.HUD_GITHUB_REPO,
  });

  return {
    accessMode: mode,
    branding,
    overview: {
      mrrUsd: stripeMetrics.mrrUsd,
      weeklyRecurringRunRateUsd: stripeMetrics.weeklyRecurringRunRateUsd,
      mrrWowPct: stripeMetrics.mrrWowPct,
      mrrWowDeltaUsd: stripeMetrics.mrrWowDeltaUsd,
      activeSubscribers: stripeMetrics.activeSubscribers,
      balanceUsd: mercuryMetrics.isAvailable ? mercuryMetrics.balanceUsd : 0,
      burnRateUsd: mercuryMetrics.isAvailable ? mercuryMetrics.burnRateUsd : 0,
      runwayMonths: financialDataAvailable
        ? financialStatus.runwayMonths
        : null,
      defaultStatus: financialDataAvailable
        ? financialStatus.isDefaultAlive
          ? 'alive'
          : 'dead'
        : 'unknown',
      defaultStatusDetail: financialStatus.defaultStatusDetail,
      financialDataAvailable,
      mrrAvailable: stripeMetrics.isAvailable,
      ...(stripeMetrics.isAvailable &&
      stripeMetrics.mrrUsd7dAgo !== undefined &&
      stripeMetrics.activeSubscribers7dAgo !== undefined
        ? {
            weekAgo: {
              mrrUsd: stripeMetrics.mrrUsd7dAgo,
              activeSubscribers: stripeMetrics.activeSubscribers7dAgo,
            },
          }
        : {}),
    },
    operations: operationsStatus,
    reliability: {
      errorRatePercent: reliabilitySummary.errorRatePercent,
      reliabilityScorePercent: reliabilitySummary.reliabilityScorePercent,
      p95LatencyMs: reliabilitySummary.p95LatencyMs,
      incidents24h: reliabilitySummary.incidents24h,
      lastIncidentAtIso,
      unresolvedSentryIssues24h: reliabilitySummary.unresolvedSentryIssues24h,
    },
    testing: buildHudTestingMetrics(),
    deployments,
    aiOps,
    sources,
    agentRuns: buildHudAgentRuns(),
    ...(gbrain ? { gbrain } : {}),
    factory,
    generatedAtIso: fetchedAtIso,
  };
}

/** Finances never leave the server on the kiosk link. */
const KIOSK_OVERVIEW: HudMetrics['overview'] = {
  mrrUsd: 0,
  activeSubscribers: 0,
  balanceUsd: 0,
  burnRateUsd: 0,
  runwayMonths: null,
  defaultStatus: 'unknown',
  defaultStatusDetail: 'Finances stay on the signed-in screen.',
  financialDataAvailable: false,
  mrrAvailable: false,
};

export async function getHudMetrics(mode: HudAccessMode): Promise<HudMetrics> {
  try {
    const metrics = await fetchHudMetrics(mode);
    return mode === 'kiosk'
      ? { ...metrics, overview: KIOSK_OVERVIEW }
      : metrics;
  } catch (error) {
    if (error instanceof ServerFetchTimeoutError) {
      logger.warn('HUD metrics fetch timed out; returning degraded payload', {
        context: error.context,
        timeoutMs: error.timeoutMs,
      });
      return {
        ...buildDegradedHudMetrics(mode, {
          context: error.context,
          timeoutMs: error.timeoutMs,
        }),
        factory: await getFactoryReadings(mode),
      };
    }

    throw error;
  }
}
