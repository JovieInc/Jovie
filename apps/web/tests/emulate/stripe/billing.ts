import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { OFFER } from '../../../lib/billing/offer/offer';

export const priceId = 'price_emulate_pro';
const { amountCents, displayName, interval } = OFFER.plans.pro;
const currency = OFFER.currency;
export const seed = {
  products: [{ id: 'prod_emulate_pro', name: displayName }],
  prices: [
    {
      id: priceId,
      product_name: displayName,
      currency,
      unit_amount: amountCents,
    },
  ],
};
export const price = {
  id: priceId,
  object: 'price',
  product: 'prod_emulate_pro',
  unit_amount: amountCents,
  currency,
  active: true,
  type: 'recurring',
  billing_scheme: 'per_unit',
  transform_quantity: null,
  recurring: {
    interval,
    interval_count: 1,
    usage_type: 'licensed',
    meter: null,
    trial_period_days: null,
  },
  livemode: false,
  metadata: {},
} satisfies Partial<Stripe.Price>;

export function id(prefix: string) {
  return prefix + '_' + randomUUID().replaceAll('-', '');
}
export function now() {
  return Math.floor(Date.now() / 1000);
}
export function metadata(params: URLSearchParams, field = 'metadata') {
  return Object.fromEntries(
    [...params]
      .filter(([key]) => key.startsWith(field + '['))
      .map(([key, value]) => [key.slice(field.length + 1, -1), value])
  );
}
export function list<T>(
  data: T[],
  url: string,
  params = new URLSearchParams()
) {
  const limit = Number(params.get('limit') ?? 10);
  return {
    object: 'list' as const,
    url,
    has_more: data.length > limit,
    data: data.slice(0, limit),
  };
}
export type Dispatch = (
  type: Stripe.Event.Type,
  object: object
) => Promise<void>;
export function paidSubscription(
  customer: string,
  params: URLSearchParams,
  selected: Stripe.Price
) {
  const created = now();
  const end = new Date(created * 1000);
  end.setUTCMonth(
    end.getUTCMonth() + (selected.recurring?.interval === 'year' ? 12 : 1)
  );
  const subId = id('sub');
  const item = {
    id: id('si'),
    object: 'subscription_item',
    price: selected,
    quantity: 1,
    subscription: subId,
    current_period_start: created,
    current_period_end: Math.floor(end.getTime() / 1000),
  } satisfies Partial<Stripe.SubscriptionItem>;
  const subscription = {
    id: subId,
    object: 'subscription',
    customer,
    status: 'active',
    created,
    livemode: false,
    metadata: metadata(params, 'subscription_data[metadata]'),
    cancel_at_period_end: false,
    latest_invoice: id('in'),
    schedule: null,
    currency: selected.currency,
  } satisfies Partial<Stripe.Subscription>;
  const amount = selected.unit_amount ?? 0;
  const invoice = {
    id: subscription.latest_invoice,
    object: 'invoice',
    created,
    customer,
    livemode: false,
    currency: selected.currency,
    amount_paid: amount,
    amount_due: amount,
    total: amount,
    amount_remaining: 0,
    status: 'paid',
    billing_reason: 'subscription_create',
    parent: {
      type: 'subscription_details',
      subscription_details: {
        subscription: subId,
        metadata: subscription.metadata,
      },
      quote_details: null,
    },
    status_transitions: {
      paid_at: created,
      finalized_at: created,
      voided_at: null,
      marked_uncollectible_at: null,
    },
  } satisfies Partial<Stripe.Invoice>;
  const intent = {
    id: id('pi'),
    object: 'payment_intent',
    created,
    customer,
    amount,
    currency: selected.currency,
    status: 'succeeded',
    latest_charge: id('ch'),
    livemode: false,
  } satisfies Partial<Stripe.PaymentIntent>;
  const charge = {
    id: intent.latest_charge,
    object: 'charge',
    created,
    customer,
    amount,
    currency: selected.currency,
    paid: true,
    status: 'succeeded',
    refunded: false,
    amount_refunded: 0,
    payment_intent: intent.id,
    livemode: false,
  } satisfies Partial<Stripe.Charge>;
  const payment = {
    id: id('inpay'),
    object: 'invoice_payment',
    invoice: invoice.id,
    amount_paid: amount,
    status: 'paid',
    payment: { type: 'payment_intent', payment_intent: intent.id },
    currency: selected.currency,
    created,
    livemode: false,
  } satisfies Partial<Stripe.InvoicePayment>;
  const line = {
    id: id('il'),
    object: 'line_item',
    amount,
    currency: selected.currency,
    quantity: 1,
    description: displayName,
    period: { start: created, end: item.current_period_end },
    pricing: {
      type: 'price_details',
      price_details: {
        price: selected.id,
        product:
          typeof selected.product === 'string'
            ? selected.product
            : selected.product.id,
      },
      unit_amount_decimal: Stripe.Decimal.from(amount),
    },
  } satisfies Partial<Stripe.InvoiceLineItem>;
  return {
    subscription: {
      ...subscription,
      items: list([item], '/v1/subscription_items'),
    },
    invoice: {
      ...invoice,
      lines: list([line], '/v1/invoices/' + invoice.id + '/lines'),
      payments: list([payment], '/v1/invoice_payments'),
    },
    intent,
    charge,
    payment,
  };
}
