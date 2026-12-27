import type Stripe from 'stripe';
import { stripe } from '@/lib/stripe/client';
import { extractStripeObjectId } from '../utils';

export async function resolveCharge(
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
export async function resolveInvoice(
  charge: Stripe.Charge
): Promise<Stripe.Invoice | null> {
  const fromCharge = await coerceInvoice(Reflect.get(charge, 'invoice'));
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

  const fromPaymentIntent = await coerceInvoice(
    Reflect.get(paymentIntent, 'invoice')
  );
  if (fromPaymentIntent) {
    return fromPaymentIntent;
  }

  const payments = await stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: paymentIntentId },
    limit: 1,
  });
  return coerceInvoice(payments.data[0]?.invoice);
}

async function coerceInvoice(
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
