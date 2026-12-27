import type Stripe from 'stripe';
import { formatAmount } from '@/lib/utils/format-number';
import { noticeEnabled } from './notice-policy';

const DAY = 86400;
const SLOT = 30 * 60; // Existing frequent cron cadence.
function slotEnd(now: Date) {
  return Math.floor(now.getTime() / (SLOT * 1000)) * SLOT;
}

export function yearlyReminder(sub: Stripe.Subscription, now: Date) {
  const item = sub.items.data[0];
  const rate = item?.price.recurring;
  if (
    !sub.livemode ||
    sub.status !== 'active' ||
    sub.cancel_at_period_end ||
    sub.cancel_at ||
    sub.pause_collection ||
    sub.items.data.length !== 1 ||
    !rate ||
    rate.interval_count !== 1 ||
    !['month', 'year'].includes(rate.interval) ||
    !item.price.unit_amount
  )
    return null;
  const renewal = new Date(item.current_period_end * 1000);
  const due = new Date(renewal.getTime() - 7 * DAY * 1000);
  const slot = slotEnd(now);
  const start = new Date((sub.trial_end ?? sub.start_date) * 1000);
  if (
    due.getTime() > slot * 1000 ||
    due.getTime() <= (slot - SLOT) * 1000 ||
    renewal.getUTCFullYear() <= start.getUTCFullYear() ||
    renewal.getUTCMonth() !== start.getUTCMonth()
  )
    return null;
  return {
    due,
    renewal,
    interval:
      rate.interval === 'month' ? ('month' as const) : ('year' as const),
  };
}

export async function runYearlyReminders(now = new Date()) {
  let sent = 0;
  if (!noticeEnabled('yearly', now)) return { sent };
  const { stripe } = await import('@/lib/stripe/client');
  const { deliverNotice } = await import('./notices.server');
  const { PRICING } = await import('@/lib/config/pricing');
  const { getPriceMappingDetails } = await import('@/lib/stripe/config');
  const end = slotEnd(now) + 7 * DAY;
  for await (const sub of stripe.subscriptions.list({
    status: 'active',
    current_period_end: { gt: end - SLOT, lte: end },
    limit: 100,
  })) {
    const reminder = yearlyReminder(sub, now);
    const price = getPriceMappingDetails(sub.items.data[0]?.price.id);
    if (
      !reminder ||
      !noticeEnabled('yearly', reminder.due) ||
      price?.listed === false ||
      price?.plan !== PRICING.pro.monthly.entitlementPlan
    )
      continue;
    const invoice = await stripe.invoices.createPreview({
      subscription: sub.id,
    });
    if (invoice.amount_due <= 0) continue;
    const amount = formatAmount(invoice.amount_due, invoice.currency).replace(
      /\.00$/,
      ''
    );
    const result = await deliverNotice(
      { subscriptionId: sub.id },
      `${sub.id}:${reminder.renewal.getUTCFullYear()}`,
      reminder.due,
      {
        purpose: 'yearly',
        amount,
        renewal: reminder.renewal,
        interval: reminder.interval,
      }
    );
    if (result?.success) sent++;
  }
  return { sent };
}
