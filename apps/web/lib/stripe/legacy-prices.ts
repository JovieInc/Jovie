/**
 * Retired Stripe price IDs still held by active subscriptions.
 *
 * These prices are NOT offered at checkout. They exist only so webhook
 * handlers and plan-change lookups can resolve legacy subscriptions to the
 * correct entitlement tier per ENTITLEMENT_REGISTRY (founding -> pro).
 */

import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { LEGACY_STRIPE_PRICE_IDS } from './price-id-mapping';

/** Entitlement tier for legacy prices (founding maps to pro per ENTITLEMENT_REGISTRY). */
export type LegacyEntitlementPlan = 'pro' | 'max';

export interface LegacyPriceDefinition {
  readonly priceId: string;
  /** Entitlement plan — founding subscribers receive pro entitlements. */
  readonly plan: LegacyEntitlementPlan;
  readonly amount: number;
  readonly interval: 'month' | 'year';
  readonly description: string;
  /**
   * A retired list price of the CURRENT Pro offer. Its subscribers keep that
   * price and exactly what the offer grants, nothing older plans had.
   */
  readonly currentOffer?: true;
}

/**
 * Known retired price IDs that may still appear on live subscriptions.
 * Prefer STRIPE_PRICE_FOUNDING_MONTHLY env when set; these are fallbacks.
 */
export const HARDCODED_LEGACY_PRICES: readonly LegacyPriceDefinition[] = [
  {
    // JOV-1769: founding member monthly — removed from checkout Mar 2026
    priceId: LEGACY_STRIPE_PRICE_IDS.foundingMonthly,
    plan: 'pro',
    amount: 1200,
    interval: 'month',
    description: 'Founding Member (legacy)',
  },
  {
    // Pre-rebrand Standard monthly (Dec 2025 .env.example)
    priceId: LEGACY_STRIPE_PRICE_IDS.standardMonthly,
    plan: 'pro',
    amount: 2000,
    interval: 'month',
    description: 'Standard Monthly (legacy)',
  },
  {
    // Pre-rebrand Standard yearly (Dec 2025 .env.example)
    priceId: LEGACY_STRIPE_PRICE_IDS.standardYearly,
    plan: 'pro',
    amount: 19200,
    interval: 'year',
    description: 'Standard Yearly (legacy)',
  },
  {
    // Artist Presence $199/month limited-access price (JOV-6257, live).
    // Retired from checkout 2026-10-20 when Pro became $12/month self-serve.
    priceId: LEGACY_STRIPE_PRICE_IDS.artistPresenceLimitedMonthly,
    plan: 'pro',
    amount: 19900,
    interval: 'month',
    description: 'Artist Presence $199 (legacy)',
  },
  {
    // Same retired $199 offer in the Stripe test account (JOV-6218).
    priceId: LEGACY_STRIPE_PRICE_IDS.artistPresenceLimitedTestMonthly,
    plan: 'pro',
    amount: 19900,
    interval: 'month',
    description: 'Artist Presence $199 test (legacy)',
  },
  {
    // Pro at $12/month, 2026-10-20 to 2026-12-25. Anyone on it keeps it.
    priceId: LEGACY_STRIPE_PRICE_IDS.proTwelveMonthly,
    plan: 'pro',
    amount: 1200,
    interval: 'month',
    description: PRO_PLAN_DISPLAY_NAME,
    currentOffer: true,
  },
  {
    // The same $12 price in the Stripe test account.
    priceId: LEGACY_STRIPE_PRICE_IDS.proTwelveTestMonthly,
    plan: 'pro',
    amount: 1200,
    interval: 'month',
    description: PRO_PLAN_DISPLAY_NAME,
    currentOffer: true,
  },
] as const;

/**
 * Plan names and monthly prices no customer may see any more. When the offer in
 * plan-prices.ts changes, its old value moves here and `scripts/invariants/
 * duplicate-literals.mjs` (scan `retired-offer`) fails on any copy left behind.
 * People still on a retired price see it through their price lock, never copy.
 */
export const RETIRED_PRO_OFFERS = [
  { retiredName: 'Artist Presence', retiredMonthlyUsd: 12 },
] as const;
