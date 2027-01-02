import 'server-only';
import type Stripe from 'stripe';
import { IdempotencyError, withIdempotency } from '@/lib/idempotency';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { captureRevenueSpineFailure } from '@/lib/observability/revenue-spine';
import { redisStoreEnvFrom, selectRedisStore } from '@/lib/redis-store';
import { stripe } from './client';
import { StripeRetryExhaustedError } from './retry';
import { soldByLink, subscriptionSeller } from './seller';

/** Leave at least this much checkout budget for Stripe after waiting on the lock. */
const CHECKOUT_LOCK_WAIT_RESERVE_MS = 500;
/** Close this many stale sessions before returning; the rest expire in after(). */
const CHECKOUT_MAX_SYNC_STALE_CLOSES = 20;

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export type CheckoutOptions = () => Stripe.RequestOptions;

type Settle = (
  session: Stripe.Checkout.Session
) => Promise<Stripe.Checkout.Session>;

// Stripe idempotency only coordinates the same press. Serialize different
// presses too, across instances, including the read before the first create.
// When Redis is down the lock covers this server alone, so checkout still
// opens and `settle` leaves the customer one session that can be paid.
export async function withCheckoutLock<T>(
  customerId: string,
  userId: string,
  options: CheckoutOptions,
  run: (settle: Settle) => Promise<T>
): Promise<T> {
  let alone = false;
  const settle: Settle = async session => {
    options();
    if (alone) await keepNewest(session, customerId, userId, options);
    return session;
  };
  for (;;) {
    options();
    try {
      return await withIdempotency(
        `checkout:${customerId}`,
        30,
        () => run(settle),
        {
          backendTimeoutMs: 1000,
          onMemoryFallback: () => {
            alone = true;
            // A test server has no Redis by design. Anywhere else it's down.
            const { kind } = selectRedisStore(redisStoreEnvFrom(process.env));
            if (kind === 'memory') return;
            captureRevenueSpineFailure({
              reportingOwner: 'checkout-route',
              stage: 'checkout',
              severity: 'degraded',
              failureCode: 'dependency_unavailable',
              userId,
            });
          },
        }
      );
    } catch (error) {
      if (!(error instanceof IdempotencyError)) throw error;
      const remainingMs = options().timeout;
      if (remainingMs !== undefined) {
        const waitMs = Math.min(
          200,
          remainingMs - CHECKOUT_LOCK_WAIT_RESERVE_MS
        );
        if (waitMs <= 0) throw error;
        await sleep(waitMs);
      } else {
        await sleep(200);
      }
    }
  }
}

async function closeCheckout(id: string, options: CheckoutOptions) {
  try {
    // Mark before expiring: the webhook can arrive before expire returns.
    const metadata = { jovie_replaced: '1' };
    await stripe.checkout.sessions.update(id, { metadata }, options());
    await stripe.checkout.sessions.expire(id, {}, options());
  } catch (error) {
    // Another server may have closed it first. Paid is never closed.
    const now = await stripe.checkout.sessions.retrieve(id, {}, options());
    if (now.status !== 'expired') throw error;
  }
}

/** Every server sees the same list, so they all agree on the one that stays. */
async function keepNewest(
  mine: Stripe.Checkout.Session,
  customerId: string,
  userId: string,
  options: CheckoutOptions
) {
  const open = await listOpenCheckouts(customerId, userId, options);
  const [newest, ...others] = open.sort(
    (a, b) => b.created - a.created || (a.id < b.id ? 1 : -1)
  );
  if (newest?.id === mine.id) {
    try {
      await Promise.all(others.map(({ id }) => closeCheckout(id, options)));
      return;
    } catch (error) {
      // The other one may just have been paid. Don't leave a second to pay.
      await closeCheckout(mine.id, options);
      throw error;
    }
  }
  if (others.some(({ id }) => id === mine.id))
    await closeCheckout(mine.id, options);
  // Answered as 503: the page's own retry picks up the session that stayed.
  throw new StripeRetryExhaustedError('settleCheckout', 1, null);
}

export async function listOpenCheckouts(
  customer: string,
  userId: string,
  options: CheckoutOptions
) {
  const sessions: Stripe.Checkout.Session[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page: Stripe.ApiList<Stripe.Checkout.Session> =
      await stripe.checkout.sessions.list(
        {
          customer,
          status: 'open',
          limit: 100,
          expand: ['data.line_items'],
          ...(cursor ? { starting_after: cursor } : {}),
        },
        options()
      );
    sessions.push(
      ...page.data.filter(
        s => s.mode === 'subscription' && s.metadata?.clerk_user_id === userId
      )
    );
    if (!page.has_more) return sessions;
    cursor = page.data.at(-1)?.id;
    if (!cursor) throw new Error('Incomplete session list');
  }
}

export async function reconcileCheckouts(
  sessions: Stripe.Checkout.Session[],
  target: {
    priceId: string;
    source: string;
    successUrl: string;
    cancelUrl: string;
  },
  options: CheckoutOptions
) {
  const reusable = sessions.find(
    s =>
      s.url &&
      s.expires_at > Date.now() / 1000 + 600 &&
      s.metadata?.jovie_replaced !== '1' &&
      s.metadata?.checkout_source === target.source &&
      soldByLink(s) === (subscriptionSeller() === 'link') &&
      s.success_url === target.successUrl &&
      s.cancel_url === target.cancelUrl &&
      s.line_items?.data.length === 1 &&
      s.line_items.data[0].price?.id === target.priceId
  );
  const stale = sessions.filter(session => session !== reusable);
  const syncStale = stale.slice(0, CHECKOUT_MAX_SYNC_STALE_CLOSES);
  const deferredStale = stale.slice(CHECKOUT_MAX_SYNC_STALE_CLOSES);
  for (let at = 0; at < syncStale.length; at += 10)
    await Promise.all(
      syncStale.slice(at, at + 10).map(({ id }) => closeCheckout(id, options))
    );
  if (deferredStale.length > 0) {
    const deferredIds = deferredStale.map(({ id }) => id);
    scheduleAfter(async () => {
      for (let at = 0; at < deferredIds.length; at += 10) {
        await Promise.all(
          deferredIds
            .slice(at, at + 10)
            .map(id => closeCheckout(id, options).catch(() => {}))
        );
      }
    });
  }
  return reusable;
}
