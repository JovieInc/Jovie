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
import {
  type LiveSubscriptionGrant,
  pickLiveGrantingSubscription,
} from '@/lib/stripe/live-subscription';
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

/**
 * Grant access to every user whose Stripe customer holds a live, plan-granting
 * subscription while the user is not Pro. Users already Pro are left to the
 * per-user pass (it owns plan and subscription-id drift).
 */
export async function sweepLiveSubscriptionsWithoutAccess(
  db: DbOrTransaction,
  stripe: Pick<Stripe, 'subscriptions'>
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
        clerkId: users.clerkId,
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
      if (!grant) continue;
      const update = await updateUserBillingStatus({
        clerkUserId: user.clerkId ?? user.id,
        isPro: true,
        plan: grant.plan,
        stripeCustomerId: user.stripeCustomerId ?? undefined,
        stripeSubscriptionId: grant.subscription.id,
        stripePriceId: grant.priceId,
        eventType: 'reconciliation_fix',
        source: 'reconciliation',
        metadata: {
          reason: 'live_subscription_without_access',
          stripeStatus: grant.subscription.status,
        },
      });
      if (update.success) {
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
