import 'server-only';
import type Stripe from 'stripe';
import { IdempotencyError, withIdempotency } from '@/lib/idempotency';
import { redisStoreEnvFrom, selectRedisStore } from '@/lib/redis-store';
import { stripe } from './client';

export type CheckoutOptions = () => Stripe.RequestOptions;

// Stripe idempotency only coordinates the same press. Serialize different
// presses too, across instances, including the read before the first create.
// A single test server with no Redis by design locks in memory; a deployment
// that should have Redis never does, so a lost connection isn't read as that.
export async function withCheckoutLock<T>(
  customerId: string,
  options: CheckoutOptions,
  run: () => Promise<T>
): Promise<T> {
  const { kind } = selectRedisStore(redisStoreEnvFrom(process.env));
  for (;;) {
    options();
    try {
      return await withIdempotency(`checkout:${customerId}`, 30, run, {
        requireBackend: kind !== 'memory',
      });
    } catch (error) {
      if (!(error instanceof IdempotencyError)) throw error;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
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
      s.success_url === target.successUrl &&
      s.cancel_url === target.cancelUrl &&
      s.line_items?.data.length === 1 &&
      s.line_items.data[0].price?.id === target.priceId
  );
  // Close leftovers together: thirty, one at a time, outlast the budget.
  const stale = sessions.filter(session => session !== reusable);
  for (let at = 0; at < stale.length; at += 10)
    await Promise.all(
      stale.slice(at, at + 10).map(async ({ id }) => {
        // Mark before expiring: the webhook can arrive before expire returns.
        const metadata = { jovie_replaced: '1' };
        await stripe.checkout.sessions.update(id, { metadata }, options());
        await stripe.checkout.sessions.expire(id, {}, options());
      })
    );
  return reusable;
}
