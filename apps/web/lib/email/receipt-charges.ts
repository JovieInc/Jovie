import type Stripe from 'stripe';
import { stripe } from '@/lib/stripe/client';
export function paidWith(
  details?: {
    card?: {
      wallet?: { type: string } | null;
      brand?: string | null;
      last4?: string | null;
    };
  } | null
) {
  const card = details?.card;
  const wallet = card?.wallet?.type;
  const title = (value: string) =>
    value
      .split('_')
      .map(part => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  const brand = card?.brand;
  const label =
    brand && card.last4 ? `${title(brand)} ending ${card.last4}` : null;
  return [wallet && title(wallet), label].filter(Boolean).join(', ') || null;
}

// Read current charges, never the customer's latest payment method or
// an old webhook snapshot. Inspect every split payment before sending.
export async function receiptCharges(invoice: string) {
  let cursor: string | undefined;
  const charges: Stripe.Charge[] = [];
  do {
    const page: Stripe.ApiList<Stripe.InvoicePayment> =
      await stripe.invoicePayments.list({
        invoice,
        status: 'paid',
        limit: 100,
        starting_after: cursor,
        expand: [
          'data.payment.payment_intent.latest_charge',
          'data.payment.charge',
        ],
      });
    for (const { payment } of page.data) {
      const intent = payment.payment_intent;
      const charge =
        payment.charge ??
        (typeof intent === 'object' ? intent?.latest_charge : null);
      if (typeof charge === 'string')
        charges.push(await stripe.charges.retrieve(charge));
      else if (charge) charges.push(charge);
      else if (payment.type !== 'payment_record')
        throw new Error('Invoice charge unavailable');
    }
    cursor = page.has_more ? page.data.at(-1)?.id : undefined;
  } while (cursor);
  return {
    blocked: charges.some(
      c => c.refunded || c.amount_refunded > 0 || c.disputed
    ),
    stripeReceipt: charges.some(c => Boolean(c.receipt_email)),
    card:
      charges.length === 1 ? paidWith(charges[0].payment_method_details) : null,
  };
}
