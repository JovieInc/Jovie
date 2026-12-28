import type { PricingOption } from '@/lib/queries/usePricingOptionsQuery';
import type { PriceLockView } from './price-lock-view';
import { resolveLockedPrice } from './price-versions';

/** Only use a validated, unambiguous price for the current monthly offer. */
export function getArtistPresenceMonthlyPrice(
  options: readonly PricingOption[],
  lock?: PriceLockView | null
): string | undefined {
  const locked = lock?.month;
  if (locked && !locked.priceId) return undefined;
  const expected =
    locked ?? resolveLockedPrice({ lock: null, interval: 'month' });
  if (!expected) return undefined;
  const matches = new Set(
    options
      .filter(
        option =>
          option.plan === 'pro' &&
          (!locked || option.priceId === locked.priceId) &&
          option.amount === expected.amountCents &&
          option.currency.toLowerCase() === expected.currency &&
          (option.interval === expected.interval ||
            option.interval === 'monthly') &&
          option.priceId.trim().length > 0
      )
      .map(option => option.priceId)
  );
  return matches.size === 1 ? [...matches][0] : undefined;
}
