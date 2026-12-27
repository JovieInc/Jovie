/**
 * Billing Sync Health Check Endpoint
 *
 * Anonymous callers receive process liveness only: `{ healthy, timestamp }`.
 * That path does not read the database or Stripe.
 *
 * Full sync detail (webhook counts, reconciliation timestamps, Pro/Stripe
 * counts, and check messages) requires an authorized caller:
 * `Authorization: Bearer ${CRON_SECRET}` (same secret as cron and
 * `/api/health/redis`) or an admin Better Auth session.
 *
 * Checks (authorized only):
 * 1. Recent webhook events are being processed
 * 2. No stuck/unprocessed webhooks
 * 3. Recent reconciliation ran successfully
 * 4. Pro user count roughly matches Stripe active subscriptions
 * 5. No paid Stripe events are waiting for reconciliation
 */

import { and, sql as drizzleSql, eq, gte, isNull } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin';
import { hasBetterAuthSessionCookie } from '@/lib/auth/auth-session-cookies';
import { RECONCILIATION_STALE_AFTER_MS } from '@/lib/billing/sync-remediation-policy';
import {
  readUnprocessedWebhookBreakdown,
  type UnprocessedWebhookBreakdown,
  unprocessedWebhookFilter,
} from '@/lib/billing/webhook-backlog-breakdown';
import { extractBearerToken, verifyCronRequest } from '@/lib/cron/auth';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { billingAuditLog, stripeWebhookEvents } from '@/lib/db/schema/billing';
import { captureError, captureWarning } from '@/lib/error-tracking';
import { RETRY_AFTER_HEALTH } from '@/lib/http/headers';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { withTimeout } from '@/lib/resilience/primitives';
import { stripe } from '@/lib/stripe/client';
import { getActivePriceIds, validateStripeConfig } from '@/lib/stripe/config';
import { NEEDS_RECONCILIATION } from '@/lib/stripe/webhooks/reconciliation';
import { toISOStringOrNull } from '@/lib/utils/date';
import { parseDate } from '@/lib/utils/date-formatting';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';

const BILLING_HEALTH_ROUTE = '/api/billing/health';

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Authorization, Cookie',
} as const;

// Cache Stripe subscription count to prevent API fan-out on every health check hit
const STRIPE_CACHE_REVALIDATE_SECONDS = 120;
const getCachedStripeSubscriptionCount = unstable_cache(
  async () => getStripeActiveSubscriptionCount(),
  ['billing-health-stripe-sub-count'],
  { revalidate: STRIPE_CACHE_REVALIDATE_SECONDS }
);

// Health check thresholds
const PRO_COUNT_TOLERANCE_PERCENT = 10; // Allow 10% variance between DB and Stripe
const MAX_STRIPE_PAGES = 10; // Limit pagination to prevent slow health checks (1000 subscriptions max)
const STRIPE_TIMEOUT_MS = 10000; // 10 second timeout for Stripe API calls

interface HealthCheckResult {
  healthy: boolean;
  timestamp: string;
  checks: {
    stripeConfig: HealthCheck;
    webhooksProcessing: HealthCheck;
    noStuckWebhooks: HealthCheck;
    noEventsNeedReconciliation: HealthCheck;
    recentReconciliation: HealthCheck;
    proCountSync: HealthCheck;
  };
  metrics: {
    proUsersInDb: number;
    activeSubscriptionsInStripe: number;
    recentWebhookCount: number;
    unprocessedWebhookCount: number;
    oldestUnprocessedWebhookAt: string | null;
    lastReconciliationAt: string | null;
    lastReconciliationSuccess: boolean | null;
    lastBillingEventAt: string | null;
    needsReconciliationCount: number;
  };
  /** Backlog by event type and livemode; null when the read failed. */
  unprocessedWebhookBreakdown: UnprocessedWebhookBreakdown | null;
}

interface HealthCheck {
  status: 'healthy' | 'warning' | 'critical';
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Cron bearer (same CRON_SECRET as other internal probes) or an admin
 * session. Anonymous requests skip both the session lookup and the
 * detailed checks.
 */
async function canReadBillingHealthDetail(request: Request): Promise<boolean> {
  if (extractBearerToken(request.headers.get('authorization'))) {
    const cronError = verifyCronRequest(request, {
      route: BILLING_HEALTH_ROUTE,
    });
    if (!cronError) return true;
  }

  const cookieHeader = request.headers.get('cookie') ?? '';
  if (!hasBetterAuthSessionCookie(cookieHeader)) return false;

  const adminError = await requireAdmin();
  return adminError === null;
}

function publicLivenessResponse() {
  return NextResponse.json(
    {
      healthy: true,
      timestamp: new Date().toISOString(),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

/**
 * GET /api/billing/health
 *
 * Anonymous: `{ healthy, timestamp }` and 200. No counts, check messages,
 * or Stripe/DB work.
 * Authorized: detailed billing sync health for monitors.
 */
export async function GET(request: Request) {
  let authorized = false;
  try {
    authorized = await canReadBillingHealthDetail(request);
  } catch (error) {
    void captureError('Billing health authorization failed', undefined, {
      route: '/api/billing/health',
    });

    logger.error('Billing health authorization failed:', error);
    return publicLivenessResponse();
  }

  if (!authorized) {
    return publicLivenessResponse();
  }

  try {
    const now = new Date();
    const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60 * 1000);
    const reconciliationStaleBefore = new Date(
      now.getTime() - RECONCILIATION_STALE_AFTER_MS
    );
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Run all checks in parallel for efficiency
    const [
      recentWebhooks,
      stuckWebhooks,
      lastReconciliation,
      proUserCount,
      stripeSubscriptionCount,
      lastBillingEvent,
      needsReconciliation,
      unprocessedWebhookBreakdown,
    ] = await Promise.all([
      // Count webhooks in last 24 hours
      withSystemIngestionSession(tx =>
        tx
          .select({ count: drizzleSql<number>`count(*)` })
          .from(stripeWebhookEvents)
          .where(gte(stripeWebhookEvents.createdAt, twentyFourHoursAgo))
      ),

      // Count stuck (unprocessed) webhooks older than 30 minutes
      withSystemIngestionSession(tx =>
        tx
          .select({
            count: drizzleSql<number>`count(*)`,
            oldestCreatedAt: drizzleSql<
              Date | string | null
            >`min(${stripeWebhookEvents.createdAt})`,
          })
          .from(stripeWebhookEvents)
          .where(unprocessedWebhookFilter(thirtyMinutesAgo))
      ),

      // A per-user repair does not prove the complete run succeeded.
      withSystemIngestionSession(tx =>
        tx
          .select({
            createdAt: billingAuditLog.createdAt,
            metadata: billingAuditLog.metadata,
          })
          .from(billingAuditLog)
          .where(
            and(
              eq(billingAuditLog.source, 'reconciliation'),
              eq(billingAuditLog.eventType, 'reconciliation_run')
            )
          )
          .orderBy(drizzleSql`${billingAuditLog.createdAt} DESC`)
          .limit(1)
      ),

      // Count Pro users in DB
      db
        .select({ count: drizzleSql<number>`count(*)` })
        .from(users)
        .where(and(eq(users.isPro, true), isNull(users.deletedAt))),

      // Get active subscription count from Stripe (cached to prevent API fan-out)
      getCachedStripeSubscriptionCount(),

      // Get most recent billing event timestamp
      db
        .select({
          lastBillingEventAt: drizzleSql<
            Date | string | null
          >`MAX(${users.lastBillingEventAt})`,
        })
        .from(users),

      // Paid Stripe events acknowledged but not yet applied (unmapped price,
      // unknown merch order, unattributed tip). Any row is money at risk.
      withSystemIngestionSession(tx =>
        tx
          .select({ count: drizzleSql<number>`count(*)` })
          .from(stripeWebhookEvents)
          .where(
            eq(stripeWebhookEvents.reconciliationStatus, NEEDS_RECONCILIATION)
          )
      ),
      // Same rows as the stuck count, grouped by type and livemode.
      readUnprocessedWebhookBreakdown(thirtyMinutesAgo),
    ]);

    const recentWebhookCount = Number(recentWebhooks[0]?.count ?? 0);
    const unprocessedWebhookCount = Number(stuckWebhooks[0]?.count ?? 0);
    const oldestUnprocessedWebhookAt =
      stuckWebhooks[0]?.oldestCreatedAt ?? null;
    const proUsersInDb = Number(proUserCount[0]?.count ?? 0);
    const lastReconciliationAt = lastReconciliation[0]?.createdAt ?? null;
    const recordedSuccess = lastReconciliation[0]?.metadata?.success;
    const lastReconciliationSuccess =
      typeof recordedSuccess === 'boolean' ? recordedSuccess : null;
    const lastBillingEventAt = lastBillingEvent[0]?.lastBillingEventAt ?? null;
    const needsReconciliationCount = Number(needsReconciliation[0]?.count ?? 0);

    // Perform health checks
    const stripeConfig = checkStripeConfig();
    const webhooksProcessing = checkWebhooksProcessing(recentWebhookCount);
    const noStuckWebhooks = checkNoStuckWebhooks(unprocessedWebhookCount);
    const noEventsNeedReconciliation = checkNoEventsNeedReconciliation(
      needsReconciliationCount
    );
    const recentReconciliation = checkRecentReconciliation(
      lastReconciliationAt,
      reconciliationStaleBefore,
      lastReconciliationSuccess
    );
    const proCountSync = checkProCountSync(
      proUsersInDb,
      stripeSubscriptionCount
    );

    // Determine overall health
    const allChecks = [
      stripeConfig,
      webhooksProcessing,
      noStuckWebhooks,
      noEventsNeedReconciliation,
      recentReconciliation,
      proCountSync,
    ];
    const hasCritical = allChecks.some(c => c.status === 'critical');

    const result: HealthCheckResult = {
      healthy: !hasCritical,
      timestamp: now.toISOString(),
      checks: {
        stripeConfig,
        webhooksProcessing,
        noStuckWebhooks,
        noEventsNeedReconciliation,
        recentReconciliation,
        proCountSync,
      },
      metrics: {
        proUsersInDb,
        activeSubscriptionsInStripe: stripeSubscriptionCount,
        recentWebhookCount,
        unprocessedWebhookCount,
        oldestUnprocessedWebhookAt: toISOStringOrNull(
          oldestUnprocessedWebhookAt
        ),
        lastReconciliationAt: toISOStringOrNull(lastReconciliationAt),
        lastReconciliationSuccess,
        lastBillingEventAt: toISOStringOrNull(lastBillingEventAt),
        needsReconciliationCount,
      },
      unprocessedWebhookBreakdown,
    };

    // Critical stays in Sentry. Warning-level results belong in the JSON
    // body for monitors — captureWarning of the string "Billing health check
    // warning" files Linear as `Error: Billing health check warning` on every
    // poll (JOV-5242).
    if (hasCritical) {
      await captureWarning('Billing health check critical', undefined, {
        service: 'billing',
        route: BILLING_HEALTH_ROUTE,
        checks: result.checks,
        metrics: result.metrics,
      });
    }

    const statusCode = hasCritical ? 503 : 200;

    return NextResponse.json(result, {
      status: statusCode,
      headers: {
        ...NO_STORE_HEADERS,
        ...(hasCritical ? { 'Retry-After': RETRY_AFTER_HEALTH } : {}),
      },
    });
  } catch (error) {
    logger.error('Billing health check failed:', error);
    void captureWarning('Billing health check failed', error, {
      service: 'billing',
      route: BILLING_HEALTH_ROUTE,
    });

    return NextResponse.json(
      {
        healthy: false,
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Health check failed',
      },
      {
        status: 503,
        headers: { ...NO_STORE_HEADERS, 'Retry-After': RETRY_AFTER_HEALTH },
      }
    );
  }
}

/**
 * Get count of active subscriptions from Stripe
 */
async function getStripeActiveSubscriptionCount(): Promise<number> {
  try {
    // Active plus trialing subscriptions.
    return (
      (await countSubscriptionsWithStatus('active')) +
      (await countSubscriptionsWithStatus('trialing'))
    );
  } catch (error) {
    void captureError('Failed to get Stripe subscription count', undefined, {
      route: '/api/billing/health',
    });

    logger.error('Failed to get Stripe subscription count:', error);
    return -1; // Return -1 to indicate error
  }
}

/**
 * Count subscriptions with a specific status, handling pagination
 * Includes pagination limit and timeout for health check efficiency
 */
async function countSubscriptionsWithStatus(
  status: 'active' | 'trialing'
): Promise<number> {
  let count = 0;
  let hasMore = true;
  let startingAfter: string | undefined;
  let pageCount = 0;

  while (hasMore && pageCount < MAX_STRIPE_PAGES) {
    pageCount++;

    const result = await withTimeout(
      stripe.subscriptions.list({
        status,
        limit: 100,
        starting_after: startingAfter,
      }),
      {
        timeoutMs: STRIPE_TIMEOUT_MS,
        context: `Stripe ${status} subscription list`,
      }
    );

    count += result.data.length;
    hasMore = result.has_more;

    if (result.data.length > 0) {
      startingAfter = result.data[result.data.length - 1].id;
    }
  }

  // If we hit the page limit, log a warning but return the count we have
  if (hasMore && pageCount >= MAX_STRIPE_PAGES) {
    logger.warn(
      `[billing-health] Hit pagination limit for ${status} subscriptions. Count may be incomplete.`
    );
  }

  return count;
}

/**
 * Check that Stripe env vars and at least one price ID are configured
 */
function checkStripeConfig(): HealthCheck {
  const configResult = validateStripeConfig();
  const activePriceIds = getActivePriceIds();
  const issues: string[] = [];

  if (!configResult.isValid) {
    issues.push(`Missing env vars: ${configResult.missingVars.join(', ')}`);
  }
  if (activePriceIds.length === 0) {
    issues.push('No price IDs configured — checkout will reject all requests');
  }

  if (issues.length > 0) {
    return {
      status: 'critical',
      message: issues.join('; '),
      details: {
        missingVars: configResult.missingVars,
        activePriceIdCount: activePriceIds.length,
      },
    };
  }

  return {
    status: 'healthy',
    message: `Stripe config valid, ${activePriceIds.length} active price(s)`,
    details: { activePriceIdCount: activePriceIds.length },
  };
}

/**
 * Check if webhooks are being processed (received in last 24h)
 */
function checkWebhooksProcessing(recentCount: number): HealthCheck {
  // In a healthy system, we should receive at least some webhooks
  // But zero webhooks might be normal for a new/quiet account
  if (recentCount === 0) {
    return {
      status: 'warning',
      message: 'No webhook events in last 24 hours',
      details: { recentCount },
    };
  }

  return {
    status: 'healthy',
    message: `${recentCount} webhook events in last 24 hours`,
    details: { recentCount },
  };
}

/**
 * Check for stuck/unprocessed webhooks
 */
function checkNoStuckWebhooks(stuckCount: number): HealthCheck {
  if (stuckCount > 10) {
    return {
      status: 'critical',
      message: `${stuckCount} stuck webhooks older than 30 minutes`,
      details: { stuckCount },
    };
  }

  if (stuckCount > 0) {
    return {
      status: 'warning',
      message: `${stuckCount} unprocessed webhooks`,
      details: { stuckCount },
    };
  }

  return {
    status: 'healthy',
    message: 'No stuck webhooks',
    details: { stuckCount },
  };
}

/**
 * Paid Stripe events that were acknowledged but not applied. Critical at any
 * count: each one is a customer who paid and may not have what they bought.
 */
function checkNoEventsNeedReconciliation(count: number): HealthCheck {
  if (count > 0) {
    return {
      status: 'critical',
      message: `${count} paid Stripe events need reconciliation`,
      details: { needsReconciliationCount: count },
    };
  }
  return {
    status: 'healthy',
    message: 'No Stripe events need reconciliation',
    details: { needsReconciliationCount: 0 },
  };
}

/**
 * Check if reconciliation ran recently
 */
function checkRecentReconciliation(
  lastRun: Date | string | null,
  threshold: Date,
  success: boolean | null
): HealthCheck {
  const lastRunDate = parseDate(lastRun);
  if (success === false) {
    return {
      status: 'critical',
      message: 'The latest reconciliation run failed',
      details: { lastRun: lastRunDate?.toISOString() ?? null, success },
    };
  }
  if (!lastRunDate) {
    return {
      status: 'warning',
      message: 'No reconciliation events found',
      details: { lastRun: null },
    };
  }

  if (lastRunDate < threshold) {
    return {
      status: 'warning',
      message: `Last reconciliation was ${Math.round(
        (Date.now() - lastRunDate.getTime()) / (60 * 60 * 1000)
      )} hours ago`,
      details: { lastRun: lastRunDate.toISOString() },
    };
  }

  return {
    status: 'healthy',
    message: 'Reconciliation ran recently',
    details: { lastRun: lastRunDate.toISOString() },
  };
}

/**
 * Check if Pro user count matches Stripe active subscriptions
 */
function checkProCountSync(dbCount: number, stripeCount: number): HealthCheck {
  if (stripeCount === -1) {
    return {
      status: 'warning',
      message: 'Could not fetch Stripe subscription count',
      details: { dbCount, stripeCount: 'error' },
    };
  }

  // Calculate difference
  const diff = Math.abs(dbCount - stripeCount);
  const percentDiff = stripeCount > 0 ? (diff / stripeCount) * 100 : 0;

  if (percentDiff > PRO_COUNT_TOLERANCE_PERCENT && diff > 5) {
    return {
      status: 'warning',
      message: `Pro count mismatch: DB has ${dbCount}, Stripe has ${stripeCount} (${percentDiff.toFixed(
        1
      )}% diff)`,
      details: { dbCount, stripeCount, diff, percentDiff },
    };
  }

  return {
    status: 'healthy',
    message: `Pro counts in sync: DB=${dbCount}, Stripe=${stripeCount}`,
    details: { dbCount, stripeCount },
  };
}
