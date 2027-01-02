import type Stripe from 'stripe';
import { stripe } from '@/lib/stripe/client';
import { soldByLink } from '@/lib/stripe/seller';

import { resolveSafeFirstName } from './templates/personalization';
import type { ReceiptFacts } from './templates/subscription-receipt';

async function firstPayment(invoice: Stripe.Invoice, subscription: string) {
  // A free initial invoice can precede the first real charge. Event order
  // cannot identify the first payment, so compare Stripe settlement times.
  const paid = invoice.status_transitions.paid_at ?? invoice.created;
  for await (const other of stripe.invoices.list({
    subscription,
    status: 'paid',
    limit: 100,
  })) {
    if (other.id === invoice.id || !other.amount_paid) continue;
    const time = other.status_transitions.paid_at ?? other.created;
    if (time < paid || (time === paid && other.id < invoice.id)) return false;
  }
  return true;
}

async function productName(product: Stripe.Price['product'] | undefined) {
  if (!product) return null;
  const item =
    typeof product === 'string'
      ? await stripe.products.retrieve(product)
      : product;
  return item.deleted ? null : item.name;
}

export async function receiptFacts(
  invoice: Stripe.Invoice,
  sub: Stripe.Subscription,
  user: {
    id: string;
    email: string;
    name: string | null;
    pending: boolean;
  },
  card: string | null
): Promise<ReceiptFacts> {
  const line = invoice.lines.data.find(
    row =>
      row.parent?.subscription_item_details &&
      !row.parent.subscription_item_details.proration
  );
  const details = line?.pricing?.price_details;
  const item =
    sub.items.data.find(
      i => i.id === line?.parent?.subscription_item_details?.subscription_item
    ) ?? sub.items.data[0];
  const recurring = item?.price.recurring;
  const interval = recurring?.interval;
  const ending = Boolean(
    sub.cancel_at_period_end ||
      sub.cancel_at ||
      sub.ended_at ||
      sub.status === 'canceled'
  );
  const [first, product, preview] = await Promise.all([
    firstPayment(invoice, sub.id),
    productName(details?.product ?? item?.price.product).catch(() => null),

    ending
      ? null
      : stripe.invoices
          .createPreview({ subscription: sub.id })
          .catch(() => null),
  ]);

  return {
    soldByLink: soldByLink(sub),
    first,
    product,
    card,
    pending: first && user.pending,
    firstName: resolveSafeFirstName(user.name, user.email.split('@')[0]),
    interval:
      interval === 'month' ||
      interval === 'week' ||
      interval === 'year' ||
      interval === 'day'
        ? (interval as ReceiptFacts['interval'])
        : undefined,
    count: recurring?.interval_count,
    amount: invoice.amount_paid,
    currency: invoice.currency,
    paidAt: invoice.status_transitions.paid_at,
    tax: invoice.total_taxes?.reduce((sum, t) => sum + t.amount, 0),
    number: invoice.number,
    url: invoice.hosted_invoice_url,
    ending,
    endsAt: ending
      ? (sub.ended_at ?? sub.cancel_at ?? item?.current_period_end)
      : null,
    nextAt: preview?.next_payment_attempt ?? item?.current_period_end,
    nextAmount: preview?.amount_due,
    nextCurrency: preview?.currency,
  };
}
