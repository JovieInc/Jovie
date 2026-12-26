import { expect, type Page } from '@playwright/test';
import type Stripe from 'stripe';
import { checkoutOrigin } from './hosted-checkout-emulator';
import { PRO_AMOUNT_CENTS } from './pro-offer';
import {
  createSignedStripeWebhook,
  materializeTestCheckoutCompletion,
  postStripeWebhook,
} from './stripe-helpers';

export async function completeClaimCheckout(
  page: Page,
  stripeClient: Stripe,
  session: Stripe.Checkout.Session,
  priceId: string
) {
  const sessionId = session.id;
  const appUserId = session.metadata?.clerk_user_id ?? '';
  expect(appUserId).not.toBe('');
  const customerId =
    typeof session.customer === 'string'
      ? session.customer
      : (session.customer?.id ?? '');
  const customer = await stripeClient.customers.retrieve(customerId);
  const email = 'deleted' in customer ? '' : (customer.email ?? '');

  const completed = await materializeTestCheckoutCompletion(stripeClient, {
    sessionId,
    priceId,
    appUserId,
    email,
  });
  if (checkoutOrigin()) {
    expect(completed.session).toMatchObject({
      amount_total: PRO_AMOUNT_CENTS,
      currency: 'usd',
    });
  } else {
    const webhook = createSignedStripeWebhook(
      stripeClient,
      'checkout.session.completed',
      completed.session
    );
    expect((await postStripeWebhook(page, webhook)).ok()).toBeTruthy();
  }

  return completed;
}
