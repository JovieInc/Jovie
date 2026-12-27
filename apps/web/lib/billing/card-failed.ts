import 'server-only';
import {
  ENTITLEMENT_REGISTRY,
  getEntitlements,
} from '@/lib/entitlements/registry';
import { stripe } from '@/lib/stripe/client';
import { getBillingAuditLog } from '@/lib/stripe/customer-sync/audit-log';
import { logger } from '@/lib/utils/logger';

const readOptions = { timeout: 2500, maxNetworkRetries: 0 };

/** Only a paid-to-free transition on this customer's still-open renewal.
 * Audit history alone can't distinguish a decline from a retry in flight. */
export async function hasFailedCard(customer: string): Promise<boolean> {
  try {
    const { data } = await getBillingAuditLog();
    // Stripe can send the past_due subscription update before or after
    // invoice.payment_failed. Only consider a contiguous run for this owner.
    if (!data?.length) return false;
    const transition = data.findIndex(row => row.previousState?.isPro === true);
    if (transition < 0) return false;
    const changes = data.slice(0, transition + 1);
    const invoice = changes.find(row => row.eventType === 'payment_failed')
      ?.metadata?.invoiceId;
    if (
      typeof invoice !== 'string' ||
      changes.some(
        row =>
          row.source !== 'webhook' ||
          row.newState?.isPro !== false ||
          row.newState.stripeCustomerId !== customer ||
          !(
            (row.eventType === 'payment_failed' &&
              row.metadata?.invoiceId === invoice) ||
            (row.eventType === 'subscription_downgraded' &&
              row.metadata?.subscriptionStatus === 'past_due')
          )
      )
    )
      return false;
    const downgrade = data[transition];
    const subscription = downgrade?.previousState.stripeSubscriptionId;
    if (
      typeof subscription !== 'string' ||
      !downgrade ||
      downgrade.previousState.stripeCustomerId !== customer ||
      typeof downgrade.previousState.plan !== 'string' ||
      getEntitlements(downgrade.previousState.plan) !==
        ENTITLEMENT_REGISTRY.pro ||
      !data.some(
        row =>
          row.eventType === 'payment_succeeded' &&
          row.newState?.stripeSubscriptionId === subscription &&
          row.newState.stripeCustomerId === customer &&
          typeof row.metadata?.grossAmountCents === 'number' &&
          row.metadata.grossAmountCents > 0
      )
    )
      return false;

    const sub = await stripe.subscriptions.retrieve(
      subscription,
      {
        expand: ['latest_invoice'],
      },
      readOptions
    );
    const bill = sub.latest_invoice;
    if (
      sub.customer !== customer ||
      sub.status !== 'past_due' ||
      sub.cancel_at ||
      sub.cancel_at_period_end ||
      sub.canceled_at ||
      !bill ||
      typeof bill === 'string' ||
      bill.id !== invoice ||
      bill.status !== 'open' ||
      bill.amount_remaining <= 0
    )
      return false;

    const payments = await stripe.invoicePayments.list(
      {
        invoice,
        limit: 2,
        status: 'open',
        expand: ['data.payment.payment_intent'],
      },
      readOptions
    );
    const intent = payments.data[0]?.payment.payment_intent;
    return (
      payments.data.length === 1 &&
      !!intent &&
      typeof intent !== 'string' &&
      intent.status === 'requires_payment_method' &&
      intent.last_payment_error?.payment_method?.type === 'card'
    );
  } catch {
    logger.warn('Could not confirm card failure for billing status');
    return false;
  }
}
