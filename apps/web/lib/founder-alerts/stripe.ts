import type Stripe from 'stripe';
import { getPlanDisplayName } from '../entitlements/registry';
import type { runActiveSubscriptionPostEffects } from '../stripe/webhooks/post-activation';
import { raiseFounderAlert } from './server';

function money(value: number | null, currency: string) {
  if (value == null || !currency) return;
  try {
    const format = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    });
    const scale = 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2);
    return format.format(value / scale).replace(/\.00$/, '');
  } catch {
    return;
  }
}
export function subscriptionAlert(
  input: Parameters<typeof runActiveSubscriptionPostEffects>[0]
) {
  const {
    appUserId,
    subscription: s,
    eventName,
    priorSubscriptionStatus,
    plan,
    stripeEventTimestamp,
  } = input;
  if (input.livemode === false || !s.livemode || s.status !== 'active' || !plan)
    return;
  if (
    eventName === 'customer.subscription.updated' &&
    !['incomplete', 'trialing'].includes(priorSubscriptionStatus ?? '')
  )
    return;
  // The activation handler already resolved the paid plan from Stripe prices.
  // Prefer the actual payment (discounts, taxes) when Stripe expanded it.
  const invoice =
    typeof s.latest_invoice === 'object' ? s.latest_invoice : null;
  const items = s.items?.data ?? [];
  const amount =
    invoice?.amount_paid ??
    input.checkoutTotal ??
    items.reduce(
      (sum, item) =>
        sum + (item.price?.unit_amount ?? 0) * (item.quantity ?? 1),
      0
    );
  if (amount <= 0) return;
  const display = getPlanDisplayName(plan);
  raiseFounderAlert({
    kind: 'paid',
    eventKey: s.id,
    account: { id: appUserId },
    occurredAt: stripeEventTimestamp,
    facts: {
      amount: money(
        amount,
        invoice?.currency ?? s.currency ?? items[0]?.price?.currency
      ),
      plan: display.startsWith('Jovie ') ? display : 'Jovie ' + display,
    },
  });
}
function customerRef(customer: string | { id: string } | null) {
  return customer
    ? { customer: typeof customer === 'string' ? customer : customer.id }
    : undefined;
}
export function billingAlert(event: Stripe.Event) {
  if (!event.livemode) return;
  const occurredAt = new Date(event.created * 1000);
  switch (event.type) {
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const s = event.data.object;
      if (
        event.type === 'customer.subscription.updated' &&
        (!s.cancel_at_period_end ||
          event.data.previous_attributes?.cancel_at_period_end !== false)
      )
        return;
      const end =
        s.items?.data?.[0]?.current_period_end ??
        Reflect.get(s, 'current_period_end') ??
        s.cancel_at ??
        s.ended_at;
      raiseFounderAlert({
        kind: 'cancelled',
        eventKey: s.id + ':' + end,
        account: customerRef(s.customer),
        facts: {
          cancellation: {
            subscription: s.id,
            deleted: event.type === 'customer.subscription.deleted',
          },
        },
        occurredAt,
      });
      break;
    }
    case 'invoice.payment_failed': {
      const invoice = event.data.object;
      raiseFounderAlert({
        kind: 'payment_failed',
        eventKey: invoice.id,
        account: customerRef(invoice.customer),
        occurredAt,
        facts: {
          amount: money(
            invoice.amount_remaining ?? invoice.amount_due,
            invoice.currency
          ),
          retry: invoice.next_payment_attempt ?? undefined,
        },
      });
      break;
    }
    case 'charge.refunded': {
      const charge = event.data.object;
      const previous = event.data.previous_attributes?.amount_refunded ?? 0;
      raiseFounderAlert({
        kind: 'refunded',
        eventKey: event.id,
        account: customerRef(charge.customer),
        occurredAt,
        facts: {
          amount: money(charge.amount_refunded - previous, charge.currency),
        },
      });
      break;
    }
    case 'refund.failed':
    case 'charge.dispute.created': {
      const object = event.data.object;
      const charge = object.charge;
      raiseFounderAlert({
        kind: event.type === 'refund.failed' ? 'refunded' : 'dispute',
        eventKey: object.id,
        occurredAt,
        account:
          typeof charge === 'string'
            ? { charge }
            : customerRef(charge?.customer ?? null),
        facts: {
          failed: event.type === 'refund.failed',
          amount: money(object.amount, object.currency),
        },
      });
    }
  }
}
