import type { PricingOption } from '@/lib/queries';

/** Label of the price the person is charged; no list-price fallback. */
export function formatVerifiedPriceLabel(
  option: PricingOption | undefined
): string | null {
  if (!option || !Number.isFinite(option.amount)) return null;

  const amount = option.amount / 100;
  const currency = option.currency?.toUpperCase() || 'USD';

  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);

  return `${formatted}/mo`;
}
