import { expect, type Page } from '@playwright/test';
import type Stripe from 'stripe';
import type { MoneyUserRow } from './golden-path-money-user';
import { checkoutOrigin, localOrigin } from './hosted-checkout-emulator';
import type { SignedStripeWebhook } from './stripe-helpers';
import { createSignedStripeWebhook, postStripeWebhook } from './stripe-helpers';

export async function exerciseBillingEvents({
  page,
  stripeClient,
  subscription,
  invoice,
  readUser,
  eventIds,
}: {
  page: Page;
  stripeClient: Stripe;
  subscription: Stripe.Subscription;
  invoice: Stripe.Invoice;
  readUser: () => Promise<MoneyUserRow | null>;
  eventIds: string[];
}) {
  const maxPrice = process.env.STRIPE_PRICE_MAX_MONTHLY;
  if (!maxPrice) throw new Error('Missing local plan-change fixture');
  const item = subscription.items.data[0];
  const now = Math.floor(Date.now() / 1000);
  const deliver = async (
    type: Stripe.Event.Type,
    object: Stripe.Event.Data.Object,
    created = now
  ) => {
    const event = createSignedStripeWebhook(
      stripeClient,
      type,
      object,
      undefined,
      created
    );
    eventIds.push(event.eventId);
    expect((await postStripeWebhook(page, event)).status()).toBe(200);
  };

  // A late failure for an invoice already recovered must not revoke access.
  // The payment handler re-reads the subscription from the local provider.
  await deliver('invoice.payment_failed', {
    ...invoice,
    status: 'open',
    amount_paid: 0,
    amount_remaining: invoice.amount_due,
    attempt_count: 1,
  });
  await expect(readUser()).resolves.toMatchObject({
    isPro: true,
    plan: 'pro',
    stripeSubscriptionId: subscription.id,
  });

  const changed = {
    ...subscription,
    items: {
      ...subscription.items,
      data: [{ ...item, price: { ...item.price, id: maxPrice } }],
    },
  };
  await deliver('customer.subscription.updated', changed);
  const max = {
    isPro: true,
    plan: 'max',
    stripePriceId: maxPrice,
    stripeSubscriptionId: subscription.id,
  };
  await expect(readUser()).resolves.toMatchObject(max);

  // Distinct event IDs ensure the ordering guard, not deduplication, wins.
  await deliver(
    'customer.subscription.deleted',
    { ...subscription, status: 'canceled' },
    now - 60
  );
  await expect(readUser()).resolves.toMatchObject(max);
  await deliver('customer.subscription.updated', subscription);
  await expect(readUser()).resolves.toMatchObject({
    isPro: true,
    plan: 'pro',
    stripePriceId: item.price.id,
  });
}

export async function readReceipt(path: string) {
  const origin = localOrigin(process.env.GOLDEN_PATH_DELIVERIES);
  const response = await fetch(origin + path, {
    headers: { authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY },
    redirect: 'error',
  });
  expect(response.status).toBe(200);
  return response.json();
}

export async function providerEvent(
  client: Stripe,
  type: Stripe.Event.Type,
  object: Stripe.Event.Data.Object & { id: string },
  eventId: string
) {
  if (!checkoutOrigin())
    return createSignedStripeWebhook(client, type, object, eventId);
  const receipt: SignedStripeWebhook = await readReceipt(
    '/' + type + '/' + object.id
  );
  const event = client.webhooks.constructEvent(
    receipt.payload,
    receipt.signature,
    process.env.STRIPE_WEBHOOK_SECRET ?? ''
  );
  expect(event).toMatchObject({
    id: receipt.eventId,
    type,
    livemode: false,
    data: { object: { id: object.id } },
  });
  return receipt;
}
