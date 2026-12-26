import { expect, type Page } from '@playwright/test';
import Stripe from 'stripe';

export function localOrigin(value: string | undefined) {
  const url = new URL(value ?? '');
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.protocol !== 'http:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('Checkout emulator requires a loopback origin');
  return url.origin;
}

export function checkoutOrigin() {
  if (process.env.JOVIE_EMULATE !== '1') return null;
  if (
    process.env.VERCEL !== undefined ||
    ['preview', 'production'].includes(process.env.VERCEL_ENV ?? '') ||
    process.env.CLAIM_DOGFOOD === '1' ||
    process.env.JOVIE_ENV === 'staging'
  ) {
    throw new Error('Checkout emulation is local only');
  }
  localOrigin(process.env.BASE_URL ?? 'http://localhost:3100');
  return localOrigin(process.env.JOVIE_EMULATE_STRIPE_ORIGIN);
}

export function testStripeClient(key: string) {
  const origin = checkoutOrigin();
  if (!origin) {
    if (key.startsWith('sk_test_emulate_'))
      throw new Error('Missing Stripe emulator');
    return new Stripe(key);
  }
  if (!key.startsWith('sk_test_emulate_'))
    throw new Error('Expected kit credentials');
  const { hostname, port } = new URL(origin);
  return new Stripe(key, {
    host: hostname,
    port: Number(port),
    protocol: 'http',
  });
}

/** Exercise the original hosted Session and wait for the signed grant. */
export async function completeLocalSession(
  client: Stripe,
  id: string,
  url: string
) {
  const origin = checkoutOrigin();
  const target = new URL(url);
  if (
    !origin ||
    target.origin !== origin ||
    target.pathname !== '/checkout/' + id
  ) {
    throw new Error('Unexpected hosted Checkout target');
  }
  const response = await fetch(origin + target.pathname + '/complete', {
    method: 'POST',
    redirect: 'manual',
  });
  expect([302, 303]).toContain(response.status);
  const session = await client.checkout.sessions.retrieve(id);
  expect(session).toMatchObject({
    id,
    status: 'complete',
    payment_status: 'paid',
    livemode: false,
  });
  const subscriptionId =
    typeof session.subscription === 'string'
      ? session.subscription
      : session.subscription?.id;
  expect(subscriptionId).toBeTruthy();
  if (!subscriptionId || typeof session.customer !== 'string')
    throw new Error('Missing local subscription owner');
  expect(response.headers.get('location')).toBe(
    session.success_url?.replace('{CHECKOUT_SESSION_ID}', id)
  );
  return { session, customerId: session.customer, subscriptionId };
}

export async function payLocalCheckout(
  page: Page,
  client: Stripe,
  id: string,
  url: string
) {
  const { session, subscriptionId } = await completeLocalSession(
    client,
    id,
    url
  );
  await expect
    .poll(async () => {
      const result = await page.request.get('/api/billing/status');
      return result.ok() ? result.json() : null;
    })
    .toMatchObject({
      isPro: true,
      plan: 'pro',
      stripeSubscriptionId: subscriptionId,
    });
  return session;
}
