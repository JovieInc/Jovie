/**
 * - charge.refunded: revoke when the latest subscription invoice is fully refunded
 * - charge.dispute.created: revoke any subscription-linked dispute immediately
 *
 * Route-level stripe_event_id uniqueness makes delivery idempotent. The
 * handler is also safe to retry: billing updates are event-ordered, a
 * redelivery after a committed revoke (duplicate_event) finishes the cancel,
 * and the keyed Stripe cancel treats already-canceled subscriptions as success.
 *
 * Local revoke alone leaves an active Stripe subscription that reconciliation can restore.
 */

import type Stripe from 'stripe';
import { markClaimPaymentsReversed } from '@/lib/claim/claim-verification.server';
import { onNotice } from '@/lib/email/notice-events';
import { captureCriticalError, logFallback } from '@/lib/error-tracking';
import { billingAlert } from '@/lib/founder-alerts/stripe';
import { sendSlackMessage } from '@/lib/notifications/providers/slack';
import {
  expireReferralOnChurn,
  reverseReferralCommission,
} from '@/lib/referrals/service';
import { alertClaimRefundFailure } from '@/lib/stripe/claim-rejection-refund';
import { stripe } from '@/lib/stripe/client';
import { updateUserBillingStatus } from '@/lib/stripe/customer-sync';
import type { BillingAuditEventType } from '@/lib/stripe/customer-sync/types';
import { cancelSubscriptionNow } from '@/lib/stripe/subscription-cancel';
import { logger } from '@/lib/utils/logger';

import type {
  HandlerResult,
  SupportedEventType,
  WebhookContext,
  WebhookHandler,
} from '../types';
import {
  extractStripeObjectId,
  extractSubscriptionIdFromInvoice,
  getCustomerId,
  getUserIdFromStripeCustomer,
  invalidateBillingCache,
  isFullyRefundedCharge,
  isLatestSubscriptionInvoice,
} from '../utils';

const CANCELABLE_STATUSES = new Set<Stripe.Subscription.Status>([
  'active',
  'trialing',
  'past_due',
  'unpaid',
  'incomplete',
]);

export class StripeWriteBlockedError extends Error {
  constructor(input: {
    subscriptionId: string;
    chargeId: string;
    subscriptionStatus: string;
    eventType: string;
  }) {
    super(
      `Stripe Dashboard: open subscription ${input.subscriptionId} (status ${input.subscriptionStatus}) and cancel it. Replay of ${input.eventType} for charge ${input.chargeId} will not call subscriptions.cancel, and will not refund, charge, or change a price.`
    );
    this.name = 'StripeWriteBlockedError';
  }
}

export class ChargeHandler implements WebhookHandler {
  readonly eventTypes: readonly SupportedEventType[] = [
    'refund.failed',
    'charge.refunded',
    'charge.dispute.created',
  ] as const;

  async handle(context: WebhookContext): Promise<HandlerResult> {
    const { event, stripeEventId, stripeEventTimestamp } = context;
    const stripeWritesAllowed = context.stripeWritesAllowed !== false;

    billingAlert(event);
    switch (event.type) {
      case 'refund.failed':
        await alertClaimRefundFailure(event.data.object);
        return { success: true };

      case 'charge.refunded':
        return this.handleRefunded(
          event.data.object as Stripe.Charge,
          stripeEventId,
          stripeEventTimestamp,
          stripeWritesAllowed
        );

      case 'charge.dispute.created':
        return this.handleDisputeCreated(
          event.data.object as Stripe.Dispute,
          stripeEventId,
          stripeEventTimestamp,
          stripeWritesAllowed
        );

      default:
        return {
          success: true,
          skipped: true,
          reason: 'unhandled_event_type',
        };
    }
  }

  /**
   * Full refund of the current subscription invoice revokes Pro.
   * Partial refunds are skipped. Historical refunds cancel commissions but
   * preserve the current subscription entitlement.
   */
  private async handleRefunded(
    charge: Stripe.Charge,
    stripeEventId: string,
    stripeEventTimestamp: Date,
    stripeWritesAllowed: boolean
  ): Promise<HandlerResult> {
    if (!isFullyRefundedCharge(charge)) {
      return {
        success: true,
        skipped: true,
        reason: 'partial_refund',
      };
    }

    return this.revokeForCharge({
      charge,
      stripeEventId,
      stripeEventTimestamp,
      eventType: 'charge_refunded',
      requireLatestInvoice: true,
      stripeEventName: 'charge.refunded',
      stripeWritesAllowed,
    });
  }

  /**
   * Any dispute on a subscription charge revokes Pro immediately.
   * Historical invoices are included: a chargeback is hostile.
   */
  private async handleDisputeCreated(
    dispute: Stripe.Dispute,
    stripeEventId: string,
    stripeEventTimestamp: Date,
    stripeWritesAllowed: boolean
  ): Promise<HandlerResult> {
    const charge = await this.resolveCharge(dispute.charge);
    if (!charge) {
      return {
        success: true,
        skipped: true,
        reason: 'dispute_has_no_charge',
      };
    }

    return this.revokeForCharge({
      charge,
      stripeEventId,
      stripeEventTimestamp,
      eventType: 'charge_disputed',
      requireLatestInvoice: false,
      stripeEventName: 'charge.dispute.created',
      stripeWritesAllowed,
      extraMetadata: {
        disputeId: dispute.id,
        disputeStatus: dispute.status,
      },
    });
  }

  private async revokeForCharge(options: {
    charge: Stripe.Charge;
    stripeEventId: string;
    stripeEventTimestamp: Date;
    eventType: Extract<
      BillingAuditEventType,
      'charge_refunded' | 'charge_disputed'
    >;
    requireLatestInvoice: boolean;
    stripeEventName: 'charge.refunded' | 'charge.dispute.created';
    stripeWritesAllowed: boolean;
    extraMetadata?: Record<string, unknown>;
  }): Promise<HandlerResult> {
    const {
      charge,
      stripeEventId,
      stripeEventTimestamp,
      eventType,
      requireLatestInvoice,
      stripeEventName,
      stripeWritesAllowed,
      extraMetadata,
    } = options;

    const invoice = await this.resolveInvoice(charge);
    if (!invoice) {
      return {
        success: true,
        skipped: true,
        reason: 'charge_has_no_invoice',
      };
    }

    const subscriptionId = extractSubscriptionIdFromInvoice(invoice);
    if (!subscriptionId) {
      return {
        success: true,
        skipped: true,
        reason: 'invoice_has_no_subscription',
      };
    }

    // Notify before downstream API/DB work so a failed revoke still raises an
    // alert. Route-level event deduplication suppresses completed deliveries;
    // retries may repeat the alert with the same event ID. Stored-event replay
    // skips the Slack alert; the remediation issue is the operator signal.
    if (stripeWritesAllowed) {
      await this.notifyChargeReversal({
        stripeEventId,
        stripeEventName,
        chargeId: charge.id,
        invoiceId: invoice.id,
        subscriptionId,
      });
    }

    // Commission reversal is invoice-scoped, independent of entitlement event
    // ordering. Historical refunds and retries after a newer billing event must
    // still remove the commission from payable earnings.
    await reverseReferralCommission(invoice.id);

    const subscription = await stripe.subscriptions.retrieve(subscriptionId);

    const notifyRefund = async (ended: boolean) => {
      if (
        eventType === 'charge_refunded' &&
        stripeWritesAllowed &&
        charge.livemode
      )
        await onNotice('subscription_refund', stripeEventTimestamp, mail =>
          mail.refundNotice(charge, invoice, ended, stripeEventTimestamp)
        );
    };
    if (
      requireLatestInvoice &&
      !isLatestSubscriptionInvoice(invoice, subscription)
    ) {
      await notifyRefund(false);
      return {
        success: true,
        skipped: true,
        reason: 'historical_invoice_refund',
      };
    }

    const userId = await this.extractUserId(
      subscription,
      charge,
      stripeEventName
    );
    if (!userId) {
      return {
        success: true,
        skipped: true,
        reason: 'cannot_identify_user_for_charge_reversal',
      };
    }

    if (!stripeWritesAllowed && CANCELABLE_STATUSES.has(subscription.status)) {
      throw new StripeWriteBlockedError({
        subscriptionId: subscription.id,
        chargeId: charge.id,
        subscriptionStatus: subscription.status,
        eventType: stripeEventName,
      });
    }

    const customerId = getCustomerId(subscription.customer);
    const result = await updateUserBillingStatus({
      clerkUserId: userId,
      isPro: false,
      stripeCustomerId: customerId ?? undefined,
      stripeSubscriptionId: null,
      expectedSubscriptionId: subscription.id,
      stripePriceId: null,
      stripeEventId,
      stripeEventTimestamp,
      eventType,
      source: 'webhook',
      metadata: {
        subscriptionStatus: subscription.status,
        invoiceId: invoice.id,
        chargeId: charge.id,
        amountRefunded: charge.amount_refunded,
        disputedAmountCents:
          eventType === 'charge_disputed' ? charge.amount : 0,
        ...extraMetadata,
      },
    });

    if (!result.success && !result.skipped) {
      await captureCriticalError(
        'Failed to downgrade user after charge reversal',
        new Error(result.error || 'Unknown error'),
        {
          userId,
          route: '/api/stripe/webhooks',
          event: stripeEventName,
        }
      );
      throw new Error(`Failed to downgrade user: ${result.error}`);
    }

    // The artist's claim card must stop promising a refund, whichever billing
    // event won the row. Runs after the cancel, which matters more.
    const reversal = {
      appUserId: result.appUserId,
      subscriptionId: subscription.id,
      reversedAt: stripeEventTimestamp,
    };

    // duplicate_event: an earlier delivery committed the revoke and then
    // failed (usually the cancel below), so Stripe redelivered. Finish the
    // same idempotent effects instead of treating the event as done; that
    // early return left the refunded subscription billing (found by the
    // billing-lifecycle TLA-ts model).
    if (result.skipped && result.skipReason !== 'duplicate_event') {
      // Every other skip still ends the reversed subscription: a stale event
      // lost the row to a newer one, a mismatch means the row already moved
      // to another subscription, and a retained grant comes from another
      // live one. The reversal itself still stands.
      await this.cancelLiveSubscription(subscription);
      await notifyRefund(false);
      await markClaimPaymentsReversed(reversal);
      if (result.skipReason === 'retained_by_live_subscription') {
        await invalidateBillingCache(result.appUserId);
      }
      return { success: true, skipped: true, reason: result.reason };
    }

    await this.cancelLiveSubscription(subscription);
    await notifyRefund(CANCELABLE_STATUSES.has(subscription.status));
    await markClaimPaymentsReversed(reversal);

    try {
      if (result.appUserId) {
        await expireReferralOnChurn(result.appUserId);
      }
    } catch (error) {
      logger.warn('Failed to expire referral on charge reversal', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }

    if (!result.appUserId) {
      throw new Error('Billing update omitted canonical app user ID');
    }
    await invalidateBillingCache(result.appUserId);

    return {
      success: true,
    };
  }

  private async notifyChargeReversal(details: {
    stripeEventId: string;
    stripeEventName: string;
    chargeId: string;
    invoiceId: string;
    subscriptionId: string;
  }): Promise<void> {
    const text = [
      `Subscription payment reversal received: ${details.stripeEventName}`,
      `Event: ${details.stripeEventId}`,
      `Charge: ${details.chargeId}; invoice: ${details.invoiceId}; subscription: ${details.subscriptionId}`,
      'Commission cancellation and entitlement processing pending. Review any previous referral payouts for manual recovery.',
    ].join('\n');

    try {
      const result = await sendSlackMessage({ text });
      if (result.status !== 'sent') {
        logger.warn('Charge reversal Slack alert was not sent', {
          stripeEventId: details.stripeEventId,
          status: result.status,
        });
      }
    } catch {
      logger.warn('Charge reversal Slack alert failed', {
        stripeEventId: details.stripeEventId,
      });
    }
  }

  private async resolveCharge(
    chargeField: Stripe.Dispute['charge']
  ): Promise<Stripe.Charge | null> {
    if (
      chargeField &&
      typeof chargeField === 'object' &&
      'object' in chargeField &&
      chargeField.object === 'charge'
    ) {
      return chargeField;
    }

    const chargeId = extractStripeObjectId(chargeField);
    if (!chargeId) {
      return null;
    }

    return stripe.charges.retrieve(chargeId);
  }

  /**
   * Older webhook payloads carry Charge.invoice / PaymentIntent.invoice.
   * On the pinned API (2026-08-26.dahlia) both are gone, and the only link
   * from a payment to its invoice is an InvoicePayment, so fall back to it.
   * Without that fallback no refund resolves its invoice (verified in Stripe
   * test mode 2026-09-27) and refunds never revoke Pro.
   */
  private async resolveInvoice(
    charge: Stripe.Charge
  ): Promise<Stripe.Invoice | null> {
    const fromCharge = await this.coerceInvoice(Reflect.get(charge, 'invoice'));
    if (fromCharge) {
      return fromCharge;
    }

    const paymentIntentId = extractStripeObjectId(charge.payment_intent);
    if (!paymentIntentId) {
      return null;
    }

    const paymentIntent =
      typeof charge.payment_intent === 'object' && charge.payment_intent
        ? charge.payment_intent
        : await stripe.paymentIntents.retrieve(paymentIntentId);

    const fromPaymentIntent = await this.coerceInvoice(
      Reflect.get(paymentIntent, 'invoice')
    );
    if (fromPaymentIntent) {
      return fromPaymentIntent;
    }

    const payments = await stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: paymentIntentId },
      limit: 1,
    });
    return this.coerceInvoice(payments.data[0]?.invoice);
  }

  private async coerceInvoice(
    invoiceField: unknown
  ): Promise<Stripe.Invoice | null> {
    if (!invoiceField) {
      return null;
    }

    if (
      typeof invoiceField === 'object' &&
      invoiceField !== null &&
      'object' in invoiceField &&
      invoiceField.object === 'invoice' &&
      'id' in invoiceField &&
      typeof invoiceField.id === 'string'
    ) {
      return invoiceField as Stripe.Invoice;
    }

    const invoiceId = extractStripeObjectId(invoiceField);
    if (!invoiceId) {
      return null;
    }

    return stripe.invoices.retrieve(invoiceId);
  }

  private async extractUserId(
    subscription: Stripe.Subscription,
    charge: Stripe.Charge,
    eventType: 'charge.refunded' | 'charge.dispute.created'
  ): Promise<string | null> {
    let userId: string | undefined = subscription.metadata?.clerk_user_id;
    const customerId =
      getCustomerId(subscription.customer) ?? getCustomerId(charge.customer);

    if (!userId && customerId) {
      await logFallback('No user ID in subscription metadata', {
        event: eventType,
      });
      userId = (await getUserIdFromStripeCustomer(customerId)) ?? undefined;
    }

    if (!userId) {
      await captureCriticalError(
        'Cannot identify user for charge reversal',
        new Error('Missing user ID for refund or dispute'),
        {
          route: '/api/stripe/webhooks',
          event: eventType,
        }
      );
    }

    return userId ?? null;
  }

  /**
   * Cancel the Stripe subscription so later webhooks and reconciliation
   * cannot restore Pro after a refund or chargeback.
   */
  private async cancelLiveSubscription(
    subscription: Stripe.Subscription
  ): Promise<void> {
    if (!CANCELABLE_STATUSES.has(subscription.status)) {
      return;
    }

    await cancelSubscriptionNow(subscription.id, 'charge-reversal');
  }
}

/**
 * Singleton instance of the ChargeHandler.
 */
export const chargeHandler = new ChargeHandler();
