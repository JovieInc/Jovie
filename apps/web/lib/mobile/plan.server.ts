import 'server-only';

import { buildChatUsageSnapshot } from '@/app/api/chat/usage/route';
import { hasFailedCard } from '@/lib/billing/card-failed';
import { cadencePhrase, planDateWord } from '@/lib/billing/offer';
import { ensurePriceLockForUser } from '@/lib/billing/price-lock.server';
import { resolveLockedPrice } from '@/lib/billing/price-versions';
import { getEntitlements } from '@/lib/entitlements/registry';
import { getAppUserEntitlements } from '@/lib/entitlements/server';
import { captureError } from '@/lib/error-tracking';
import { stripe } from '@/lib/stripe/client';
import { getUserBillingInfoByAppId } from '@/lib/stripe/customer-sync/billing-info';
import { logger } from '@/lib/utils/logger';

const readOptions = { timeout: 2500, maxNetworkRetries: 0 };

export interface MobilePlan {
  readonly contract: 'jovie.plan/v1';
  /** False while billing can't be read, so the app never calls a payer Free. */
  readonly verified: boolean;
  readonly plan: string;
  readonly name: string;
  readonly paid: boolean;
  /** Null when the weekly count can't be read. Sending waits then, too. */
  readonly messages: {
    readonly limit: number;
    readonly remaining: number;
    readonly nearLimit: boolean;
    readonly resetAt: string | null;
  } | null;
  readonly cardFailed: boolean;
  /** The next date that matters, with its own word: "Renews" or "Ends". */
  readonly nextDate: { readonly word: string; readonly at: string } | null;
  /** What Pro costs this person, and what it adds. Null for a paid plan. */
  readonly offer: {
    readonly name: string;
    readonly amountCents: number;
    readonly currency: string;
    /** How it reads after the amount: "a month". */
    readonly cadence: string;
    readonly messages: number;
    readonly adds: readonly {
      readonly label: string;
      readonly value: string;
    }[];
  } | null;
}

async function readNextDate(
  subscriptionId: string
): Promise<MobilePlan['nextDate']> {
  try {
    const subscription = await stripe.subscriptions.retrieve(
      subscriptionId,
      {},
      readOptions
    );
    const end = subscription.items.data[0]?.current_period_end;
    const ending =
      subscription.cancel_at ??
      (subscription.cancel_at_period_end ? end : null);
    // A renewal that is late, unpaid or paused has no date to promise.
    const renewing =
      subscription.status === 'active' && !subscription.pause_collection;
    const at = ending ?? (renewing ? end : null);
    if (!at) return null;
    return {
      word: planDateWord(Boolean(ending)),
      at: new Date(at * 1000).toISOString(),
    };
  } catch {
    logger.warn('Could not read the renewal date for the mobile plan');
    return null;
  }
}

async function readOffer(userId: string): Promise<MobilePlan['offer']> {
  try {
    // The price this person was promised, exactly as the web shows it.
    const lock = await ensurePriceLockForUser(userId, 'first_view');
    const price = resolveLockedPrice({ lock, interval: 'month' });
    if (!price) return null;
    const pro = getEntitlements('pro');
    const { limits, booleans } = pro;
    return {
      name: pro.marketing.displayName,
      amountCents: price.amountCents,
      currency: price.currency,
      cadence: cadencePhrase('month'),
      messages: limits.aiWeeklyMessageLimit,
      adds: [
        {
          label: 'Messages to Jovie',
          value: `${limits.aiWeeklyMessageLimit} a week`,
        },
        {
          label: 'Saved contacts',
          value:
            limits.contactsLimit === null
              ? 'No limit'
              : String(limits.contactsLimit),
        },
        {
          label: 'Playlist pitches',
          value:
            limits.aiPitchGenPerRelease === null
              ? 'No limit'
              : `${limits.aiPitchGenPerRelease} a release`,
        },
        ...(booleans.canAccessMerchCreation
          ? [{ label: 'Merch from your covers', value: 'Included' }]
          : []),
        ...(booleans.canBeVerified
          ? [{ label: 'Verified badge', value: 'Included' }]
          : []),
      ],
    };
  } catch (error) {
    await captureError('Mobile plan price unavailable', error, {
      route: '/api/mobile/v1/plan',
    });
    return null;
  }
}

/** Everything the iPhone needs to say what plan someone is on. Read only. */
export async function readMobilePlan(userId: string): Promise<MobilePlan> {
  const entitlements = await getAppUserEntitlements(userId);
  const verified = entitlements.billingVerification !== 'unavailable';
  const paid = verified && entitlements.isPro && !entitlements.isTrialing;
  const [usage, billing, offer] = await Promise.all([
    buildChatUsageSnapshot({
      userId,
      entitlementPlan: entitlements.plan,
    }).catch(() => null),
    verified ? getUserBillingInfoByAppId(userId) : null,
    verified && !paid ? readOffer(userId) : null,
  ]);
  const account = billing?.success ? billing.data : undefined;
  const [nextDate, cardFailed] = await Promise.all([
    paid && account?.stripeSubscriptionId
      ? readNextDate(account.stripeSubscriptionId)
      : null,
    // The web's own test for a declined renewal, so both say the same thing.
    account &&
    !account.isPro &&
    account.stripeCustomerId &&
    !account.stripeSubscriptionId
      ? hasFailedCard(account.stripeCustomerId)
      : false,
  ]);
  return {
    contract: 'jovie.plan/v1',
    verified,
    plan: entitlements.plan,
    name: getEntitlements(entitlements.plan).marketing.displayName,
    paid,
    messages: usage && {
      limit: usage.weeklyLimit,
      remaining: usage.remaining,
      nearLimit: usage.isNearLimit,
      resetAt: usage.resetAt,
    },
    cardFailed,
    nextDate,
    offer,
  };
}
