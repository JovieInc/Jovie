/**
 * Live Subscription Sweep
 *
 * Reconciles from Stripe's side: every live subscription that grants a paid
 * plan must belong to a user who has that access. The per-user pass only
 * revisits users who still store a subscription id, so a customer whose
 * downgrade cleared the id while another subscription kept paying was never
 * looked at again (found by the TLA-ts model in scripts/formal/models).
 * This pass closes that whole class: whatever the cause, a paying customer left on Free
 * is granted access on the next daily run.
 */

import { and, eq, inArray, isNull } from 'drizzle-orm';
import type Stripe from 'stripe';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { updateUserBillingStatus } from '@/lib/stripe/customer-sync';
import type { UpdateBillingStatusResult } from '@/lib/stripe/customer-sync/types';
import {
  type LiveSubscriptionGrant,
  pickLiveGrantingSubscription,
} from '@/lib/stripe/live-subscription';
import { invalidateBillingCache } from '@/lib/stripe/webhooks/utils';
import { extractCustomerId } from './subscription-status-resolver';

/** Stripe list page size (its maximum). */
const PAGE_SIZE = 100;

/** Safety limit per status: 50 pages is 5,000 live subscriptions. */
export const MAX_SWEEP_PAGES = 50;

/** Customer ids per users lookup. */
const CUSTOMER_LOOKUP_CHUNK = 100;

const LIVE_STATUSES = ['active', 'trialing'] as const;

export interface LiveSubscriptionSweepResult {
  subscriptionsChecked: number;
  fixed: number;
  errors: string[];
  /** True when a status listing stopped at MAX_SWEEP_PAGES with more left. */
  truncated: boolean;
}

async function listLiveSubscriptions(
  stripe: Pick<Stripe, 'subscriptions'>,
  status: (typeof LIVE_STATUSES)[number]
): Promise<{ subscriptions: Stripe.Subscription[]; truncated: boolean }> {
  const subscriptions: Stripe.Subscription[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < MAX_SWEEP_PAGES; page++) {
    const result = await stripe.subscriptions.list({
      status,
      limit: PAGE_SIZE,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    subscriptions.push(...result.data);
    const last = result.data.at(-1);
    if (!result.has_more || !last) return { subscriptions, truncated: false };
    startingAfter = last.id;
  }
  return { subscriptions, truncated: true };
}

/** Group by customer and keep the subscription that grants access. */
function grantsByCustomer(
  subscriptions: readonly Stripe.Subscription[]
): Map<string, LiveSubscriptionGrant> {
  const byCustomer = new Map<string, Stripe.Subscription[]>();
  for (const subscription of subscriptions) {
    const customerId = extractCustomerId(subscription.customer);
    if (!customerId) continue;
    const list = byCustomer.get(customerId) ?? [];
    list.push(subscription);
    byCustomer.set(customerId, list);
  }
  const grants = new Map<string, LiveSubscriptionGrant>();
  for (const [customerId, list] of byCustomer) {
    const grant = pickLiveGrantingSubscription(list);
    if (grant) grants.set(customerId, grant);
  }
  return grants;
}

// Webhook and repair share the atomic billing writer. A repeat for the
// same account version cannot write a second grant or reset a newer plan.
export async function repairFreeAccount(
  user: { id: string; billingVersion: number; stripeCustomerId: string },
  grant: LiveSubscriptionGrant
): Promise<UpdateBillingStatusResult> {
  if (
    extractCustomerId(grant.subscription.customer) !== user.stripeCustomerId
  ) {
    return { success: false, error: 'Stripe customer mismatch' };
  }
  const update = await updateUserBillingStatus({
    clerkUserId: user.id,
    repairFreeAccount: { id: user.id, billingVersion: user.billingVersion },
    isPro: true,
    plan: grant.plan,
    stripeCustomerId: user.stripeCustomerId,
    stripeSubscriptionId: grant.subscription.id,
    stripePriceId: grant.priceId,
    stripeEventId: `repair:${grant.subscription.id}:${user.billingVersion}`,
    eventType: 'reconciliation_fix',
    source: 'reconciliation',
    metadata: {
      reason: 'live_subscription_without_access',
      stripeStatus: grant.subscription.status,
    },
  });
  if (update.success && !update.skipped) await invalidateBillingCache(user.id);
  return update;
}

/**
 * Grant access to every user whose Stripe customer holds a live, plan-granting
 * subscription while the user is not Pro. Users already Pro are left to the
 * per-user pass (it owns plan and subscription-id drift).
 */
export async function sweepLiveSubscriptionsWithoutAccess(
  db: DbOrTransaction,
  stripe: Pick<Stripe, 'subscriptions'>,
  observeActive?: (subscription: Stripe.Subscription) => void
): Promise<LiveSubscriptionSweepResult> {
  const result: LiveSubscriptionSweepResult = {
    subscriptionsChecked: 0,
    fixed: 0,
    errors: [],
    truncated: false,
  };

  const live: Stripe.Subscription[] = [];
  for (const status of LIVE_STATUSES) {
    const listed = await listLiveSubscriptions(stripe, status);
    for (const sub of listed.subscriptions) {
      if (sub.status === 'active') observeActive?.(sub);
    }
    live.push(...listed.subscriptions);
    result.truncated ||= listed.truncated;
  }
  result.subscriptionsChecked = live.length;

  const grants = grantsByCustomer(live);
  const customerIds = [...grants.keys()];

  for (
    let start = 0;
    start < customerIds.length;
    start += CUSTOMER_LOOKUP_CHUNK
  ) {
    const chunk = customerIds.slice(start, start + CUSTOMER_LOOKUP_CHUNK);
    const lockedOut = await db
      .select({
        id: users.id,
        billingVersion: users.billingVersion,
        stripeCustomerId: users.stripeCustomerId,
      })
      .from(users)
      .where(
        // A deleted account keeps its customer id only while the
        // stale-customer sweep still has to cancel its billing; it is never
        // granted access again.
        and(
          inArray(users.stripeCustomerId, chunk),
          eq(users.isPro, false),
          isNull(users.deletedAt)
        )
      );

    for (const user of lockedOut) {
      const grant = user.stripeCustomerId
        ? grants.get(user.stripeCustomerId)
        : undefined;
      if (!grant || !user.stripeCustomerId) continue;
      const update = await repairFreeAccount(
        { ...user, stripeCustomerId: user.stripeCustomerId },
        grant
      );
      if (update.success) {
        if (update.skipped) continue;
        result.fixed++;
      } else {
        result.errors.push(
          `Live subscription ${grant.subscription.id} not granted to user ${user.id}: ${update.error ?? 'unknown error'}`
        );
      }
    }
  }

  return result;
}
