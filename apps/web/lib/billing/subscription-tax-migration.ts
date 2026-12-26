import 'server-only';
import type Stripe from 'stripe';
import { assertTaxBehavior, salesTaxMode } from './sales-tax';

export function migrationOptions(key: string, flags: string[]) {
  if (!/^(sk|rk)_(live|test)_.+/.test(key))
    throw new Error('Expected Stripe key');
  if (key.includes('_live_') && !flags.includes('--allow-live'))
    throw new Error('Live key requires --allow-live');
  if (flags.includes('--apply') && !flags.includes('--confirm'))
    throw new Error('Apply requires --confirm');
  if (salesTaxMode() === 'off') throw new Error('Sales tax is off');
  return { apply: flags.includes('--apply') };
}

export async function migrateSubscription(
  stripe: Stripe,
  sub: Stripe.Subscription,
  apply: boolean
) {
  if (salesTaxMode() === 'off') throw new Error('Sales tax is off');
  if (!['active', 'trialing', 'past_due'].includes(sub.status))
    return 'inactive';
  if (sub.schedule || sub.items.has_more || sub.items.data.length !== 1)
    return 'review schedule or items';
  const item = sub.items.data[0];
  if (!item?.price || !sub.metadata.clerk_user_id) return 'review ownership';
  await assertTaxBehavior(item.price, stripe);
  const customer = sub.customer;
  if (
    typeof customer === 'string' ||
    customer.deleted ||
    !customer.address?.country ||
    customer.tax?.location?.source !== 'billing_address' ||
    !['supported', 'not_collecting'].includes(customer.tax.automatic_tax)
  )
    return 'needs billing address';
  if (sub.automatic_tax.enabled) return 'already enabled';
  if (!apply) return 'would enable';
  await stripe.subscriptions.update(sub.id, {
    automatic_tax: { enabled: true },
    proration_behavior: 'none',
  });
  return 'enabled';
}
