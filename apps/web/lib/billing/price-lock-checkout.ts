/** JOV-INV-048 consumer: checkout and plan-change price resolution. */
import {
  PRICE_VERSIONS,
  type PriceInterval,
  type PriceLockSnapshot,
  type ResolvedLockedPrice,
  resolveLockedPrice,
} from './price-versions';
export type LockedCheckoutExpectation = Pick<
  ResolvedLockedPrice,
  'amountCents' | 'currency' | 'interval'
>;
export class LockedPriceUnavailable extends Error {
  constructor() {
    super(
      'We could not verify your locked price. No payment was taken. Please contact support.'
    );
  }
}
export function resolveCheckoutPrice(input: {
  readonly requestedPriceId: string;
  readonly requestedMapping: {
    readonly plan: string;
    readonly interval: PriceInterval;
    readonly amount?: number;
    readonly legacy?: boolean;
  } | null;
  readonly lock: PriceLockSnapshot | null;
}) {
  const { requestedPriceId, requestedMapping, lock } = input;
  const listed = { kind: 'list', priceId: requestedPriceId } as const;
  const ownedInterval =
    requestedPriceId === lock?.stripePriceIdMonthly
      ? 'month'
      : requestedPriceId === lock?.stripePriceIdYearly
        ? 'year'
        : null;
  const ownsPrice = ownedInterval !== null;
  if (!lock) return listed;
  if (
    requestedMapping &&
    (requestedMapping.plan !== lock.plan ||
      (ownedInterval && requestedMapping.interval !== ownedInterval))
  ) {
    throw new LockedPriceUnavailable();
  }
  const interval = ownedInterval ?? requestedMapping?.interval;
  if (!interval || !PRICE_VERSIONS.some(version => version.plan === lock.plan))
    throw new LockedPriceUnavailable();
  const price = resolveLockedPrice({ lock, interval });
  if (
    !price?.locked ||
    !price.stripePriceId?.trim() ||
    !Number.isSafeInteger(price.amountCents) ||
    price.amountCents <= 0
  )
    throw new LockedPriceUnavailable();
  if (
    !ownsPrice &&
    requestedMapping?.amount !== undefined &&
    price.amountCents > requestedMapping.amount
  ) {
    throw new Error(
      'The locked price exceeds the requested offer; select the locked price explicitly'
    );
  }
  return {
    kind: 'locked',
    priceId: price.stripePriceId,
    plan: lock.plan,
    expectation: {
      amountCents: price.amountCents,
      currency: price.currency,
      interval,
    },
    substituted: price.stripePriceId !== requestedPriceId && !ownsPrice,
  } as const;
}
