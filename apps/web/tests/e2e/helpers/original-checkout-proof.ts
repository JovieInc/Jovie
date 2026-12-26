import type Stripe from 'stripe';
import { PRO_AMOUNT_CENTS } from './pro-offer';

export interface ExpectedCheckout {
  readonly sessionId: string;
  readonly appUserId: string;
  readonly customerId: string;
  readonly priceId: string;
  readonly runId: string;
}

export interface OriginalCheckoutProof {
  readonly session: Stripe.Checkout.Session;
  readonly event: Stripe.CheckoutSessionCompletedEvent;
  readonly subscription: Stripe.Subscription;
  readonly invoice: Stripe.Invoice;
}

function id(value: string | { id: string } | null | undefined): string | null {
  return typeof value === 'string' ? value : (value?.id ?? null);
}

const PROVIDER_READ_OPTIONS = { timeout: 5000, maxNetworkRetries: 0 };

async function readCheckoutAttempts(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
  customerId: string
) {
  const attempts = await stripe.paymentIntents.list(
    { customer: customerId, created: { gte: session.created }, limit: 10 },
    PROVIDER_READ_OPTIONS
  );
  return attempts.data.filter(
    attempt =>
      attempt.livemode === false &&
      id(attempt.customer) === customerId &&
      attempt.created >= session.created &&
      attempt.amount === session.amount_total &&
      attempt.currency === session.currency
  );
}

/** Read the decline for the original run's customer after its Checkout opened. */
export async function readOriginalCheckoutDecline(
  stripe: Stripe,
  session: Stripe.Checkout.Session
): Promise<boolean> {
  const customerId = id(session.customer);
  if (
    session.livemode !== false ||
    !session.id.startsWith('cs_test_') ||
    session.mode !== 'subscription' ||
    session.status !== 'open' ||
    !customerId
  ) {
    throw new Error(
      'Decline readback requires the original TEST Checkout customer'
    );
  }
  const attempts = await readCheckoutAttempts(stripe, session, customerId);
  return attempts.some(
    attempt =>
      attempt.status === 'requires_payment_method' &&
      attempt.last_payment_error?.code === 'card_declined'
  );
}

/** Capture provider state before owned cleanup when hosted Checkout fails to return. */
export async function readOriginalCheckoutPaymentProgress(
  stripe: Stripe,
  expected: ExpectedCheckout
) {
  const session = await stripe.checkout.sessions.retrieve(
    expected.sessionId,
    {},
    PROVIDER_READ_OPTIONS
  );
  if (
    !session.id.startsWith('cs_test_') ||
    session.id !== expected.sessionId ||
    session.livemode !== false ||
    session.mode !== 'subscription' ||
    id(session.customer) !== expected.customerId ||
    session.metadata?.clerk_user_id !== expected.appUserId ||
    session.metadata?.run_id !== expected.runId
  ) {
    throw new Error('Original TEST Checkout diagnostic ownership mismatch');
  }
  const attempts = await readCheckoutAttempts(
    stripe,
    session,
    expected.customerId
  ).catch(() => null);
  return {
    session: session.status,
    payment: session.payment_status,
    attempts: attempts?.length ?? null,
    needsAction:
      attempts?.some(attempt => attempt.status === 'requires_action') ?? null,
    needsPaymentMethod:
      attempts?.some(attempt => attempt.status === 'requires_payment_method') ??
      null,
    succeeded:
      attempts?.some(attempt => attempt.status === 'succeeded') ?? null,
  };
}

/** A paid fixture subscription is not proof that its original Checkout completed. */
export function assertOriginalCheckoutProof(
  proof: OriginalCheckoutProof,
  expected: ExpectedCheckout
) {
  const { session, event, subscription, invoice } = proof;
  if (
    session.id !== expected.sessionId ||
    session.livemode !== false ||
    session.mode !== 'subscription' ||
    session.status !== 'complete' ||
    session.payment_status !== 'paid' ||
    !id(session.subscription)
  ) {
    throw new Error('Original TEST Checkout Session must be complete and paid');
  }
  if (
    session.metadata?.clerk_user_id !== expected.appUserId ||
    session.metadata?.run_id !== expected.runId ||
    id(session.customer) !== expected.customerId ||
    session.currency !== 'usd' ||
    session.amount_subtotal !== PRO_AMOUNT_CENTS
  ) {
    throw new Error(
      'Original Checkout has different actor, run, customer or amount'
    );
  }
  const completed = event.data.object;
  if (
    !event.id.startsWith('evt_') ||
    event.id.startsWith('evt_jovie_e2e_') ||
    event.livemode !== false ||
    event.type !== 'checkout.session.completed' ||
    completed.id !== session.id ||
    completed.livemode !== false ||
    completed.status !== 'complete' ||
    completed.payment_status !== 'paid' ||
    id(completed.customer) !== expected.customerId ||
    id(completed.subscription) !== id(session.subscription) ||
    completed.metadata?.clerk_user_id !== expected.appUserId ||
    completed.metadata?.run_id !== expected.runId
  ) {
    throw new Error(
      'Provider completion event does not prove this original Checkout'
    );
  }
  if (
    subscription.id !== id(session.subscription) ||
    subscription.livemode !== false ||
    subscription.status !== 'active' ||
    id(subscription.customer) !== expected.customerId ||
    subscription.items.data.length !== 1 ||
    subscription.items.data[0]?.price.id !== expected.priceId ||
    subscription.items.data[0]?.quantity !== 1
  ) {
    throw new Error(
      'Original Checkout subscription does not match the paid fixture'
    );
  }
  if (
    invoice.id !== id(subscription.latest_invoice) ||
    invoice.livemode !== false ||
    invoice.status !== 'paid' ||
    id(invoice.customer) !== expected.customerId ||
    (session.automatic_tax?.enabled &&
      (invoice.automatic_tax?.status !== 'complete' ||
        !invoice.customer_address?.country ||
        !subscription.automatic_tax.enabled)) ||
    invoice.amount_paid !== session.amount_total ||
    invoice.currency !== session.currency
  ) {
    throw new Error('Original Checkout has no matching paid TEST invoice');
  }
  return {
    sessionId: session.id,
    subscriptionId: subscription.id,
    customerId: expected.customerId,
    eventId: event.id,
    invoiceId: invoice.id,
  };
}

/**
 * Read Stripe's original objects via supported APIs. This never creates a
 * subscription, completes a Session-shaped copy, or manufactures an event.
 * https://docs.stripe.com/api/checkout/sessions has no complete endpoint.
 */
export async function readOriginalCheckoutProof(
  stripe: Stripe,
  expected: ExpectedCheckout
): Promise<OriginalCheckoutProof> {
  const request = PROVIDER_READ_OPTIONS;
  const session = await stripe.checkout.sessions.retrieve(
    expected.sessionId,
    {},
    request
  );
  const subscriptionId = id(session.subscription);
  if (
    session.livemode !== false ||
    session.status !== 'complete' ||
    session.payment_status !== 'paid' ||
    !subscriptionId
  ) {
    throw new Error('Original TEST Checkout Session must be complete and paid');
  }
  let event: Stripe.CheckoutSessionCompletedEvent | undefined;
  let startingAfter: string | undefined;
  for (let batch = 0; batch < 3; batch++) {
    const events = await stripe.events.list(
      {
        type: 'checkout.session.completed',
        created: { gte: session.created },
        limit: 100,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      },
      request
    );
    event = events.data.find(
      (candidate): candidate is Stripe.CheckoutSessionCompletedEvent =>
        candidate.type === 'checkout.session.completed' &&
        candidate.data.object.id === expected.sessionId
    );
    if (event || !events.has_more) break;
    startingAfter = events.data.at(-1)?.id;
    if (!startingAfter || batch === 2) {
      throw new Error(
        'Provider completion event lookup exceeded its bounded window'
      );
    }
  }
  if (!event) {
    throw new Error(
      'Provider checkout.session.completed event not found for original Session'
    );
  }
  const subscription = await stripe.subscriptions.retrieve(
    subscriptionId,
    {},
    request
  );
  const invoiceId = id(subscription.latest_invoice);
  if (!invoiceId)
    throw new Error('Original Checkout subscription omitted its invoice');
  const invoice = await stripe.invoices.retrieve(invoiceId, {}, request);
  const proof = { session, event, subscription, invoice };
  assertOriginalCheckoutProof(proof, expected);
  return proof;
}
