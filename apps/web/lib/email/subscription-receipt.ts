import 'server-only';
import type Stripe from 'stripe';
import { isInternalAccount } from '@/lib/accounts/internal-account';
import { captureCriticalError } from '@/lib/error-tracking';
import { stripe } from '@/lib/stripe/client';
import { soldByLink } from '@/lib/stripe/seller';
import { extractSubscriptionIdFromInvoice } from '@/lib/stripe/webhooks/utils';
import { sendStreamEmail } from './gateway';
import { receiptCharges } from './receipt-charges';
import { receiptFacts } from './receipt-facts';
import {
  acceptedAt,
  claimReceipt,
  finishReceipt,
  receiptRecipient,
} from './receipt-ledger';
import { openRelease } from './release-start';
import { getSubscriptionReceipt } from './templates/subscription-receipt';

// Tim, Dec 26 2026, payment email only, paid invoices only.
// Fixed to Stripe settlement time so redelivery cannot backfill old payments.
const RELEASE = Date.parse('2026-12-27T01:00:00Z');
const GRACE = 10 * 60_000;
const LOOKBACK = 48 * 3600_000;
type Recipient = Awaited<ReturnType<typeof receiptRecipient>>;
function eligible(invoice: Stripe.Invoice) {
  return (
    invoice.livemode === true &&
    invoice.amount_paid > 0 &&
    Boolean(invoice.id) &&
    (invoice.status_transitions?.paid_at ?? 0) * 1000 >= RELEASE
  );
}

async function deliver(
  invoice: Stripe.Invoice,
  subscription: Stripe.Subscription,
  user: Recipient,
  card: string | null,
  retry: boolean
) {
  const key = 'subscription-receipt:' + invoice.id;
  const job = await claimReceipt(key, retry);
  if (!job) return 'missing delivery log';
  if (!user?.email) {
    await finishReceipt(job, 'no address');
    return 'no address';
  }
  const delivery = { invoiceId: invoice.id, email: user.email };
  let reason = 'provider refused';
  let messageId: string | undefined;
  try {
    const facts = await receiptFacts(
      invoice,
      subscription,
      {
        ...user,
        email: user.email,
      },
      card
    );
    const result = await sendStreamEmail({
      stream: 'transactional',
      purpose: 'subscription-receipt',
      consent: { basis: 'account-transaction' },
      to: user.email,

      idempotencyKey: key,
      ...getSubscriptionReceipt(facts),
    });
    if (result.status === 'sent' && result.messageId?.trim())
      messageId = result.messageId;
    if (result.status === 'skipped') {
      if (result.code === 'purpose-held') reason = 'held';
      if (result.code === 'suppressed') reason = 'suppressed';
    }
  } catch {
    // The audit retries a failed attempt even when the transport throws.
  }
  await finishReceipt(job, messageId ? null : reason, {
    ...delivery,
    messageId,
  });
  return messageId ? 'accepted' : reason;
}

export async function sendSubscriptionReceipt(
  invoice: Stripe.Invoice,
  subscription: Stripe.Subscription,
  userId: string
) {
  if (!eligible(invoice) || subscription.status === 'trialing') return;
  const user = await receiptRecipient('', userId);
  if (user && isInternalAccount(user)) return;
  const charge = await receiptCharges(invoice.id);
  // Link sends its own receipt for what it sells. Ours still says how to cancel.
  if (charge.blocked || (charge.stripeReceipt && !soldByLink(subscription)))
    return;
  await deliver(invoice, subscription, user, charge.card, false);
}

async function auditInvoice(
  invoice: Stripe.Invoice,
  now: number,
  since: number
) {
  const paid = (invoice.status_transitions?.paid_at ?? 0) * 1000;
  if (!eligible(invoice) || paid < since || now - paid < GRACE) return false;
  const subscriptionId = extractSubscriptionIdFromInvoice(invoice);
  if (!subscriptionId) return false;

  const customer =
    typeof invoice.customer === 'string'
      ? invoice.customer
      : invoice.customer?.id;
  const user = customer ? await receiptRecipient(customer) : undefined;
  if (isInternalAccount(user ?? { email: invoice.customer_email }))
    return false;
  const charge = await receiptCharges(invoice.id);
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (charge.stripeReceipt && !soldByLink(subscription)) {
    const warning = await claimReceipt('stripe-receipt-warning:' + invoice.id);
    if (!warning) return false;
    await captureCriticalError(
      'Stripe receipt requested for subscription invoice',
      new Error('receipt_email present'),
      { invoiceId: invoice.id, reason: 'receipt_email' }
    );
    await finishReceipt(warning, null);
    return true;
  }
  if (charge.blocked) return false;
  const accepted = await acceptedAt(invoice.id);
  if (accepted && accepted.getTime() <= paid + GRACE) return false;
  if (subscription.status === 'trialing') return false;
  const report = await claimReceipt('subscription-receipt-audit:' + invoice.id);
  if (!report) return false;
  let reason = 'late';
  if (!accepted) {
    const outcome = await deliver(
      invoice,
      subscription,
      user,
      charge.card,
      true
    );
    if (outcome !== 'accepted') reason = outcome;
  }
  await captureCriticalError(
    'Subscription receipt missed ten-minute deadline',
    new Error(reason),
    { invoiceId: invoice.id, reason }
  );
  await finishReceipt(report, null);
  return true;
}

// Stripe's event history is independent of local webhook and delivery writes.
// Filtering invoice creation time would miss old invoices paid on recovery.
export async function auditSubscriptionReceipts(now = Date.now()) {
  let reported = 0;
  const since = Math.max(RELEASE, now - LOOKBACK, await openRelease(now));
  for await (const event of stripe.events.list({
    type: 'invoice.payment_succeeded',
    created: { gte: Math.floor(since / 1000) },
    limit: 100,
  })) {
    const invoice = event.data.object as Stripe.Invoice;
    try {
      if (await auditInvoice(invoice, now, since)) reported++;
    } catch {
      await captureCriticalError(
        'Unable to verify subscription receipt',
        new Error('Receipt audit failed'),
        { invoiceId: invoice.id, reason: 'verification failed' }
      );
    }
  }
  return { reported };
}
