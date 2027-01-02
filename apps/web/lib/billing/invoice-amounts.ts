import type Stripe from 'stripe';

// Use the invoice as issued, even after a mode change. Allocate partial
// payments proportionally and preserve the full cash amount for refunds.
export function invoiceRevenue(
  invoice: Pick<
    Stripe.Invoice,
    'amount_paid' | 'total' | 'total_excluding_tax' | 'total_taxes'
  >
) {
  const { amount_paid: paid, total, total_excluding_tax: net } = invoice;
  if (!total || paid <= 0) return paid;
  const tax =
    net == null
      ? (invoice.total_taxes?.reduce((sum, line) => sum + line.amount, 0) ?? 0)
      : total - net;
  return Math.max(0, paid - Math.round(tax * Math.min(1, paid / total)));
}
