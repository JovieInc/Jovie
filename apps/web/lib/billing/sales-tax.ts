import 'server-only';
import type Stripe from 'stripe';
import { env } from '@/lib/env-server';

export function salesTaxMode() {
  const mode = env.STRIPE_SALES_TAX;
  return mode === 'added' || mode === 'included' ? mode : 'off';
}

export function shouldMentionSalesTax(): boolean {
  return salesTaxMode() !== 'off';
}

export function subscriptionTax() {
  return salesTaxMode() === 'off' ? {} : { automatic_tax: { enabled: true } };
}

export async function assertTaxBehavior(price: Stripe.Price, stripe?: Stripe) {
  const mode = salesTaxMode();
  if (mode === 'off') return;
  const expected = mode === 'added' ? 'exclusive' : 'inclusive';
  let behavior = price.tax_behavior;
  if (behavior === 'unspecified') {
    if (!stripe)
      throw new Error('Stripe client required to check account tax default');
    const { defaults } = await stripe.tax.settings.retrieve();
    // Stripe infers exclusive for USD. Do not guess for other currencies.
    behavior =
      defaults.tax_behavior === 'inferred_by_currency' &&
      price.currency === 'usd'
        ? 'exclusive'
        : defaults.tax_behavior;
  }
  if (behavior !== expected) {
    throw new Error(
      `Stripe price ${price.id} requires tax_behavior=${expected} for STRIPE_SALES_TAX=${mode}. Check the price and Stripe Tax default.`
    );
  }
}

// Hosted portal changes bypass the app's locked-price and tax checks.
export async function checkTaxPortal(stripe: Stripe) {
  if (salesTaxMode() === 'off') return;
  const { data } = await stripe.billingPortal.configurations.list({
    is_default: true,
    active: true,
  });
  const features = data[0]?.features;
  if (
    !features ||
    features.subscription_update.enabled ||
    !features.customer_update.enabled ||
    !features.customer_update.allowed_updates.includes('address') ||
    !features.invoice_history.enabled
  ) {
    throw new Error(
      'Enable billing address updates and invoice history and disable subscription updates in the default Stripe portal.'
    );
  }
}
