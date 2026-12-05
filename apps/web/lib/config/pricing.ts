import 'server-only';

import { getStripePriceIds } from '@/lib/stripe/price-ids';
import { ARTIST_VISIBILITY_OFFER, PLAN_PRICES, toCents } from './plan-prices';

export const PRICING = {
  pro: {
    monthly: {
      priceId: getStripePriceIds().artistVisibilityProMonthly,
      amount: toCents(PLAN_PRICES.pro.monthly),
      label: ARTIST_VISIBILITY_OFFER.pro.displayName,
      entitlementPlan: 'pro',
      billingTier: 'pro',
      interval: 'month',
    },
  },
} as const;

export type PlanTier = 'free' | 'pro' | 'max';
