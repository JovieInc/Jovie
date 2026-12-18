/**
 * Daily billing reconciliation via the consolidated daily-maintenance cron:
 * replay stored Stripe events, repair subscription status, and check price locks.
 */

import { sql as drizzleSql, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import { runPriceLockReconcile } from '@/lib/billing/price-lock-reconcile.server';
import {
  BATCH_SIZE,
  fetchUserBatch,
  processSingleUser,
  type ReconciliationStats,
  updateStatsFromResult,
} from '@/lib/billing/reconciliation/batch-processor';
import { sweepLiveSubscriptionsWithoutAccess } from '@/lib/billing/reconciliation/live-subscription-sweep';
import {
  replayUnprocessedStripeWebhooks,
  type WebhookReplaySummary,
} from '@/lib/billing/webhook-replay';
import { verifyCronRequest } from '@/lib/cron/auth';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { billingAuditLog } from '@/lib/db/schema/billing';
import { env } from '@/lib/env-server';
import { captureCriticalError, captureWarning } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { stripe } from '@/lib/stripe/client';
import { updateUserBillingStatus } from '@/lib/stripe/customer-sync';
import { isActiveSubscription } from '@/lib/stripe/webhooks/utils';
import { logger } from '@/lib/utils/logger';

// Safety limit: process max 5000 users per run
const MAX_BATCHES = 50;
const FIRST_PASS_CONCURRENCY = 5;
const SECOND_PASS_REPAIR_CONCURRENCY = 5;

export const runtime = 'nodejs';
export const maxDuration = 60; // Allow up to 60 seconds for reconciliation

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

// Vercel Cron secret for authentication
const CRON_SECRET = env.CRON_SECRET;

interface ReconciliationResult {
  success: boolean;
  stats: ReconciliationStats;
  errors: string[];
  duration: number;
  webhookReplay: WebhookReplaySummary;
}

/**
 * Core logic for billing reconciliation.
 * Exported for use by the consolidated /api/cron/daily-maintenance handler.
 */
export async function runReconciliation(): Promise<ReconciliationResult> {
  const startTime = Date.now();

  const stats: ReconciliationStats = {
    usersChecked: 0,
    mismatches: 0,
    fixed: 0,
    errors: 0,
    orphanedSubscriptions: 0,
    staleCustomers: 0,
  };
  const errors: string[] = [];
  const observedSubscriptions = new Map<string, Stripe.Subscription>();
  let webhookReplay: WebhookReplaySummary = {
    processed: 0,
    blocked: [],
    failed: [],
    needsReconciliation: [],
    testModeOrphans: [],
  };
  let result: ReconciliationResult | undefined;
  let failure: unknown;

  try {
    webhookReplay = await replayUnprocessedStripeWebhooks();
    errors.push(
      ...webhookReplay.blocked.map(
        issue => `Webhook ${issue.stripeEventId} blocked: ${issue.reason}`
      ),
      ...webhookReplay.failed.map(
        issue => `Webhook ${issue.stripeEventId} failed: ${issue.reason}`
      ),
      ...webhookReplay.needsReconciliation.map(
        issue =>
          `Webhook ${issue.stripeEventId} needs reconciliation: ${issue.reason}`
      )
    );

    await reconcileUsersWithSubscriptions(stats, errors, observedSubscriptions);
    await reconcileProUsersWithoutSubscription(stats, errors);
    await reconcileLiveSubscriptionsWithoutAccess(stats, errors);
    await checkStaleCustomers(stats);
    await reconcilePriceLocksSafely(errors, observedSubscriptions);

    const duration = Date.now() - startTime;
    result = {
      success:
        stats.errors === 0 &&
        webhookReplay.blocked.length === 0 &&
        webhookReplay.failed.length === 0 &&
        webhookReplay.needsReconciliation.length === 0,
      stats,
      errors,
      duration,
      webhookReplay,
    };

    logger.info('[billing-reconciliation] Completed:', result);

    const unfixedMismatches = stats.mismatches - stats.fixed;
    if (stats.fixed > 0) {
      logger.info('[billing-reconciliation] Auto-fixed billing mismatches', {
        fixed: stats.fixed,
        mismatches: stats.mismatches,
        orphanedSubscriptions: stats.orphanedSubscriptions,
      });
    }

    // Only alert on actionable failures. Successfully repaired mismatches are
    // expected self-healing behavior and should not page Sentry.
    if (!result.success || unfixedMismatches > 0) {
      await captureWarning('Billing reconciliation found issues', undefined, {
        stats,
        unfixedMismatches,
        errors: errors.slice(0, 5),
        webhookReplay,
      });
    }

    return result;
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    await recordReconciliationRun({
      success: failure === undefined && (result?.success ?? false),
      duration: Date.now() - startTime,
      stats,
      errorCount: errors.length,
      webhookReplay,
      failure,
    });
  }
}

/** Price lock reconcile, isolated so it never masks billing reconciliation. */
async function reconcilePriceLocksSafely(
  errors: string[],
  observedSubscriptions: ReadonlyMap<string, Stripe.Subscription>
): Promise<void> {
  try {
    const result = await runPriceLockReconcile({
      async *listSubscriptions() {
        yield* observedSubscriptions.values();
      },
    });
    logger.info('[billing-reconciliation] Price lock reconcile', {
      checked: result.summary.checked,
      counts: result.summary.counts,
      backfilled: result.backfill.created,
    });
  } catch (error) {
    errors.push('Price lock reconcile failed');
    await captureCriticalError('Price lock reconcile failed', error, {
      job: 'price-lock-reconcile',
    });
  }
}

async function recordReconciliationRun(input: {
  success: boolean;
  duration: number;
  stats: ReconciliationStats;
  errorCount: number;
  webhookReplay: WebhookReplaySummary;
  failure: unknown;
}): Promise<void> {
  await withSystemIngestionSession(tx =>
    tx.insert(billingAuditLog).values({
      eventType: 'reconciliation_run',
      source: 'reconciliation',
      metadata: {
        action: 'reconciliation_run',
        success: input.success,
        durationMs: input.duration,
        errorCount: input.errorCount,
        stats: input.stats,
        webhookReplay: input.webhookReplay,
        failure:
          input.failure instanceof Error
            ? { name: input.failure.name, message: input.failure.message }
            : input.failure === undefined
              ? null
              : { name: 'UnknownError' },
      },
    })
  );
}

/** Authenticated daily billing reconciliation endpoint. */
export async function GET(request: Request) {
  const authError = verifyCronRequest(request, {
    route: '/api/cron/billing-reconciliation',
    cronSecret: CRON_SECRET,
  });
  if (authError) return authError;

  try {
    const result = await runReconciliation();
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    await captureCriticalError('Billing reconciliation failed', error, {});

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Reconciliation failed',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

type UserBatch = Awaited<ReturnType<typeof fetchUserBatch>>;

async function processUserChunk(
  userChunk: UserBatch,
  stats: ReconciliationStats,
  errors: string[],
  observedSubscriptions: Map<string, Stripe.Subscription>
): Promise<void> {
  const results = await Promise.allSettled(
    userChunk.map(user =>
      processSingleUser(db, stripe, user, subscription => {
        observedSubscriptions.set(subscription.id, subscription);
      })
    )
  );

  for (let i = 0; i < results.length; i++) {
    stats.usersChecked++;
    const result = results[i];
    const user = userChunk[i];

    if (result.status === 'fulfilled') {
      updateStatsFromResult(stats, errors, user.id, result.value);
    } else {
      stats.errors++;
      const message =
        result.reason instanceof Error
          ? result.reason.message
          : String(result.reason);
      errors.push(`Error processing user ${user?.id ?? 'unknown'}: ${message}`);
    }
  }
}

/**
 * Reconcile users who have a subscription ID stored in DB
 * Uses cursor-based pagination to handle >100 users.
 *
 * Each user's subscription is looked up individually via Stripe's retrieve
 * API rather than fetching the entire subscription corpus.
 */
async function reconcileUsersWithSubscriptions(
  stats: ReconciliationStats,
  errors: string[],
  observedSubscriptions: Map<string, Stripe.Subscription>
): Promise<void> {
  let lastUserId: string | null = null;
  let lastBatchWasFull = false;
  let batchCount = 0;

  while (batchCount < MAX_BATCHES) {
    batchCount++;

    const batch = await fetchUserBatch(db, lastUserId);
    if (batch.length === 0) break;
    lastBatchWasFull = batch.length === BATCH_SIZE;

    // Update cursor to last user in batch before parallel processing
    const lastUser = batch.at(-1);
    if (!lastUser) break;
    lastUserId = lastUser.id;

    // Process users with bounded concurrency to avoid Stripe rate limits
    for (
      let chunkStart = 0;
      chunkStart < batch.length;
      chunkStart += FIRST_PASS_CONCURRENCY
    ) {
      const userChunk = batch.slice(
        chunkStart,
        chunkStart + FIRST_PASS_CONCURRENCY
      );
      await processUserChunk(userChunk, stats, errors, observedSubscriptions);
    }

    if (batch.length < BATCH_SIZE) break;
  }

  if (batchCount >= MAX_BATCHES && lastBatchWasFull && lastUserId) {
    const [remainingUsersResult] = await db
      .select({
        count: drizzleSql<number>`count(*)`,
      })
      .from(users)
      .where(
        drizzleSql`${users.stripeSubscriptionId} IS NOT NULL AND ${users.id} > ${lastUserId}`
      );
    const estimatedRemainingUsers = Number(remainingUsersResult?.count ?? 0);

    await captureWarning('Billing reconciliation hit batch limit', undefined, {
      batchCount,
      usersChecked: stats.usersChecked,
      estimatedRemainingUsers,
    });
  }
}

/**
 * Reconcile users marked as Pro but without a subscription ID
 * This shouldn't happen normally but could due to bugs or manual edits.
 *
 * For each user with a Stripe customer ID, fetches their subscriptions
 * directly from Stripe rather than scanning the full corpus.
 */
async function reconcileProUsersWithoutSubscription(
  stats: ReconciliationStats,
  errors: string[]
): Promise<void> {
  // Find Pro users without subscription ID
  const proUsersWithoutSub = await db
    .select({
      id: users.id,
      clerkId: users.clerkId,
      isPro: users.isPro,
      stripeCustomerId: users.stripeCustomerId,
    })
    .from(users)
    .where(
      drizzleSql`${users.isPro} = true AND ${users.stripeSubscriptionId} IS NULL AND ${effectiveIsAdmin} = false`
    )
    .limit(50);

  for (
    let chunkStart = 0;
    chunkStart < proUsersWithoutSub.length;
    chunkStart += SECOND_PASS_REPAIR_CONCURRENCY
  ) {
    const userChunk = proUsersWithoutSub.slice(
      chunkStart,
      chunkStart + SECOND_PASS_REPAIR_CONCURRENCY
    );

    const results = await Promise.allSettled(
      userChunk.map(async user => {
        try {
          return {
            userId: user.id,
            result: await repairProUserWithoutSubscription(user),
          };
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          throw new Error(`user ${user.id}: ${message}`);
        }
      })
    );

    for (const result of results) {
      stats.usersChecked++;

      if (result.status === 'fulfilled') {
        stats.mismatches += result.value.result.mismatches;
        stats.fixed += result.value.result.fixed;
        continue;
      }

      stats.errors++;
      const message =
        result.reason instanceof Error
          ? result.reason.message
          : String(result.reason);
      errors.push(`Error processing Pro user repair: ${message}`);
    }
  }
}

/**
 * Stripe-side pass: a live, plan-granting subscription whose user is on Free
 * is granted access. Catches lockouts the per-user pass cannot see because
 * the user no longer stores a subscription id.
 */
async function reconcileLiveSubscriptionsWithoutAccess(
  stats: ReconciliationStats,
  errors: string[]
): Promise<void> {
  const sweep = await sweepLiveSubscriptionsWithoutAccess(db, stripe);
  stats.mismatches += sweep.fixed + sweep.errors.length;
  stats.fixed += sweep.fixed;
  stats.errors += sweep.errors.length;
  errors.push(...sweep.errors);
  if (sweep.truncated) {
    await captureWarning(
      'Billing reconciliation live subscription sweep hit page limit',
      undefined,
      { subscriptionsChecked: sweep.subscriptionsChecked }
    );
  }
}

async function repairProUserWithoutSubscription(user: {
  id: string;
  stripeCustomerId: string | null;
}): Promise<{ mismatches: number; fixed: number }> {
  if (user.stripeCustomerId) {
    // Targeted lookup: fetch only this customer's subscriptions
    const customerSubs = await stripe.subscriptions.list({
      customer: user.stripeCustomerId,
      status: 'all',
      limit: 10,
    });
    const activeSubscription = customerSubs.data.find(subscription =>
      isActiveSubscription(subscription.status)
    );

    if (activeSubscription) {
      // They have an active subscription - link it
      await db
        .update(users)
        .set({
          stripeSubscriptionId: activeSubscription.id,
          billingUpdatedAt: new Date(),
          billingVersion: drizzleSql`${users.billingVersion} + 1`,
        })
        .where(eq(users.id, user.id));
      try {
        await withSystemIngestionSession(tx =>
          tx.insert(billingAuditLog).values({
            userId: user.id,
            eventType: 'reconciliation_fix',
            previousState: { stripeSubscriptionId: null },
            newState: { stripeSubscriptionId: activeSubscription.id },
            source: 'reconciliation',
            metadata: {
              reason: 'linked_active_subscription',
            },
          })
        );
      } catch (auditError) {
        await captureCriticalError(
          'Billing audit log insert failed after user update',
          auditError,
          { userId: user.id, eventType: 'reconciliation_fix' }
        );
      }

      return { mismatches: 1, fixed: 1 };
    }
  }

  // No active subscription found - they shouldn't be Pro. Same writer as the
  // webhook: resets plan, bumps the billing version and writes the audit row
  // in one transaction (the old direct update left plan='pro', isPro=false).
  const result = await updateUserBillingStatus({
    clerkUserId: user.id,
    isPro: false,
    stripeSubscriptionId: null,
    eventType: 'reconciliation_fix',
    source: 'reconciliation',
    metadata: { reason: 'no_active_subscription' },
  });
  if (!result.success) {
    throw new Error(result.error ?? 'Failed to downgrade Pro user');
  }

  return { mismatches: 1, fixed: 1 };
}

/**
 * Check for stale Stripe customers (customers where user might be deleted)
 * This is a lighter check - just logs issues for manual review
 */
async function checkStaleCustomers(stats: ReconciliationStats): Promise<void> {
  // Find users with customer IDs but marked as deleted
  const deletedUsersWithCustomers = await db
    .select({
      id: users.id,
      clerkId: users.clerkId,
      stripeCustomerId: users.stripeCustomerId,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(
      drizzleSql`${users.deletedAt} IS NOT NULL AND ${users.stripeCustomerId} IS NOT NULL`
    )
    .limit(20);

  for (const user of deletedUsersWithCustomers) {
    stats.staleCustomers++;

    // Just log for now - don't automatically delete Stripe customers
    // This requires manual review to avoid accidental deletion
    await captureWarning(
      'Stale Stripe customer found for deleted user',
      undefined,
      {
        userId: user.id,
        clerkId: user.clerkId,
        stripeCustomerId: user.stripeCustomerId,
        deletedAt: user.deletedAt,
      }
    );
  }
}
