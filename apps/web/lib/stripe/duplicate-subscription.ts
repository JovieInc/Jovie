/**
 * Duplicate subscription guard at checkout completion.
 *
 * The checkout route checks for an existing live subscription only when it
 * creates a session (checkExistingPlanSubscription), so two sessions opened
 * before either completed both turn into live subscriptions, and the customer
 * pays twice. checkout.session.completed is the last point that sees both.
 *
 * Rule: among the customer's live subscriptions that grant a Jovie plan, the
 * earliest created (ties by id) is kept and any other one is cancelled at
 * once, with a keyed cancel and no proration. The choice does not depend on
 * which checkout webhook arrives first, so two deliveries can never cancel
 * both. The cancelled subscription's payment is not refunded here: an
 * operator refunds it with the existing claim-rejection refund tooling after
 * the critical alert, so nothing can refund twice.
 *
 * Found by the billing-lifecycle TLA-ts model (scripts/formal/models).
 */
import 'server-only';

import type Stripe from 'stripe';

import { captureCriticalError } from '@/lib/error-tracking';
import { sendSlackMessage } from '@/lib/notifications/providers/slack';
import { logger } from '@/lib/utils/logger';

import { stripe as defaultStripe } from './client';
import {
  cancelSubscriptionNow,
  listBillableSubscriptions,
} from './subscription-cancel';
import {
  resolvePlanFromPriceIds,
  subscriptionPriceIds,
} from './subscription-plan';

const LIVE_STATUSES = new Set<Stripe.Subscription.Status>([
  'active',
  'trialing',
]);

function grantsPlan(subscription: Stripe.Subscription): boolean {
  return (
    LIVE_STATUSES.has(subscription.status) &&
    resolvePlanFromPriceIds(subscriptionPriceIds(subscription)) !== null
  );
}

/** The live plan subscription a customer keeps: earliest created, then id. */
export function pickSubscriptionToKeep(
  subscriptions: readonly Stripe.Subscription[]
): Stripe.Subscription | null {
  let keep: Stripe.Subscription | null = null;
  for (const subscription of subscriptions) {
    if (!grantsPlan(subscription)) continue;
    if (
      !keep ||
      subscription.created < keep.created ||
      (subscription.created === keep.created && subscription.id < keep.id)
    ) {
      keep = subscription;
    }
  }
  return keep;
}

export interface DuplicateSubscriptionResult {
  readonly canceledSubscriptionId: string;
  readonly keptSubscriptionId: string;
}

/**
 * When `subscription` is a second live plan subscription of its customer,
 * cancel it and raise the refund alert. Returns null when it is the one to
 * keep. Throws on a Stripe failure so the webhook is retried.
 */
export async function cancelIfDuplicateSubscription(
  subscription: Stripe.Subscription,
  customerId: string | null,
  client: Pick<Stripe, 'subscriptions'> = defaultStripe
): Promise<DuplicateSubscriptionResult | null> {
  if (!customerId || !grantsPlan(subscription)) return null;

  const billable = await listBillableSubscriptions(customerId, client);
  const candidates = billable.some(entry => entry.id === subscription.id)
    ? billable
    : [...billable, subscription];
  const keep = pickSubscriptionToKeep(candidates);
  if (!keep || keep.id === subscription.id) return null;

  await cancelSubscriptionNow(
    subscription.id,
    'duplicate-subscription',
    client
  );

  const result = {
    canceledSubscriptionId: subscription.id,
    keptSubscriptionId: keep.id,
  };
  await flagForRefund(result);
  return result;
}

async function flagForRefund(
  result: DuplicateSubscriptionResult
): Promise<void> {
  await captureCriticalError(
    'Duplicate subscription canceled at checkout; return its payment',
    new Error('Second live subscription for one customer'),
    {
      route: '/api/stripe/webhooks',
      event: 'checkout.session.completed',
      ...result,
    }
  );
  try {
    await sendSlackMessage({
      text: [
        'Duplicate subscription canceled at checkout completion.',
        `Canceled: ${result.canceledSubscriptionId}; kept: ${result.keptSubscriptionId}`,
        'The customer paid twice: return the payment for the canceled subscription with the admin billing tools.',
      ].join('\n'),
    });
  } catch {
    logger.warn('Duplicate subscription Slack alert failed', result);
  }
}
