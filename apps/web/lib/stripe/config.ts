/**
 * Stripe Configuration and Price-to-Plan Mapping
 *
 * This file contains the centralized mapping of Stripe price IDs to internal plan names.
 * Only used on the server side for security.
 *
 * Pricing tiers and amounts are defined in lib/config/plan-prices.ts (single source of truth).
 * Free tier has no Stripe subscription.
 *
 * Active prices are offered at checkout. Legacy prices resolve webhooks for retired
 * subscriptions but are excluded from checkout and plan-change options.
 */

import 'server-only';

import {
  ARTIST_VISIBILITY_OFFER,
  PRO_PLAN_DISPLAY_NAME,
  toCents,
} from '@/lib/config/plan-prices';
import { PRICING } from '@/lib/config/pricing';
import { publicEnv } from '@/lib/env-public';
import { env } from '@/lib/env-server';
import { HARDCODED_LEGACY_PRICES } from './legacy-prices';
import { getStripePriceIds } from './price-ids';

// Plan types supported by the application
export type PlanType = 'free' | 'pro' | 'max';

// Price mapping interface
export interface PriceMapping {
  priceId: string;
  plan: PlanType;
  amount: number;
  currency: string;
  interval: 'month' | 'year';
  description: string;
  /** When true, excluded from checkout and plan-change option lists. */
  legacy?: boolean;
  /** Product-specific checkout prices stay out of the general pricing grid. */
  listed?: boolean;
  /** Exact offer grants; legacy plan aliases do not inherit these. */
  offerCapabilities?: typeof ARTIST_VISIBILITY_OFFER.pro.capabilities;
}

const toMappingRecord = (
  mappings: PriceMapping[]
): Record<string, PriceMapping> =>
  mappings
    .filter(mapping => Boolean(mapping.priceId))
    .reduce<Record<string, PriceMapping>>((acc, mapping) => {
      acc[mapping.priceId] = mapping;
      return acc;
    }, {});

// Current active price mappings (checkout-eligible)
const buildActivePriceMappings = (): Record<string, PriceMapping> => {
  const priceIds = getStripePriceIds();
  const mappings: PriceMapping[] = [
    {
      priceId: priceIds.artistVisibilityProMonthly || '',
      plan: 'pro',
      amount: toCents(ARTIST_VISIBILITY_OFFER.pro.monthlyUsd),
      currency: ARTIST_VISIBILITY_OFFER.pro.currency,
      interval: ARTIST_VISIBILITY_OFFER.pro.interval,
      description: PRO_PLAN_DISPLAY_NAME,
      offerCapabilities: ARTIST_VISIBILITY_OFFER.pro.capabilities,
    },
  ];

  return toMappingRecord(mappings);
};

/**
 * Retired Stripe prices still on active subscriptions.
 * founding -> pro per ENTITLEMENT_REGISTRY.getEntitlements('founding').
 */
const buildLegacyPriceMappings = (): Record<string, PriceMapping> => {
  const priceIds = getStripePriceIds();
  const mappings: PriceMapping[] = [
    {
      priceId: priceIds.youtubeThumbnailsFounderMonthly || '',
      plan: 'pro',
      amount: 2900,
      currency: 'usd',
      interval: 'month',
      description: 'YouTube Thumbnails Founder',
      listed: false,
      legacy: true,
    },

    {
      priceId: priceIds.proMonthly || '',
      plan: PRICING.pro.monthly.entitlementPlan,
      amount: 3900,
      currency: 'usd',
      legacy: true,
      interval: PRICING.pro.monthly.interval,
      description: PRICING.pro.monthly.label,
    },
    {
      priceId: priceIds.proAnnual || priceIds.proYearly || '',
      plan: PRICING.pro.annual.entitlementPlan,
      amount: PRICING.pro.annual.amount,
      currency: 'usd',
      legacy: true,
      interval: PRICING.pro.annual.interval,
      description: PRICING.pro.annual.label,
    },
    {
      priceId: priceIds.maxMonthly || priceIds.growthMonthly || '',
      plan: PRICING.max.monthly.entitlementPlan,
      amount: PRICING.max.monthly.amount,
      currency: 'usd',
      legacy: true,
      interval: PRICING.max.monthly.interval,
      description: PRICING.max.monthly.label,
    },
    {
      priceId: priceIds.maxYearly || priceIds.growthYearly || '',
      plan: PRICING.max.annual.entitlementPlan,
      amount: PRICING.max.annual.amount,
      currency: 'usd',
      legacy: true,
      interval: PRICING.max.annual.interval,
      description: PRICING.max.annual.label,
    },
  ];

  if (priceIds.foundingMonthly) {
    mappings.push({
      priceId: priceIds.foundingMonthly,
      plan: 'pro',
      amount: 1200,
      currency: 'usd',
      interval: 'month',
      description: 'Founding Member (legacy)',
      legacy: true,
    });
  }

  for (const legacy of HARDCODED_LEGACY_PRICES) {
    if (mappings.some(mapping => mapping.priceId === legacy.priceId)) {
      continue;
    }
    mappings.push({
      priceId: legacy.priceId,
      plan: legacy.plan,
      amount: legacy.amount,
      currency: 'usd',
      interval: legacy.interval,
      description: legacy.description,
      legacy: true,
      ...(legacy.currentOffer
        ? { offerCapabilities: ARTIST_VISIBILITY_OFFER.pro.capabilities }
        : {}),
    });
  }

  return toMappingRecord(mappings);
};

export const ACTIVE_PRICE_MAPPINGS: Record<string, PriceMapping> =
  buildActivePriceMappings();

const LEGACY_PRICE_MAPPINGS: Record<string, PriceMapping> =
  buildLegacyPriceMappings();

// Checkout must keep the active offer, but a shared identifier is ambiguous
// evidence for capabilities granted to existing subscribers.
const activePriceIds = Object.keys(ACTIVE_PRICE_MAPPINGS);
export const PRICE_MAPPING_COLLISIONS: ReadonlySet<string> = new Set(
  activePriceIds.filter(id => Object.hasOwn(LEGACY_PRICE_MAPPINGS, id))
);

/** All price IDs for webhook/plan lookup (active + legacy). */
export const PRICE_MAPPINGS: Record<string, PriceMapping> = {
  ...LEGACY_PRICE_MAPPINGS,
  ...ACTIVE_PRICE_MAPPINGS,
};

/**
 * Get plan type from Stripe price ID
 * Used in webhooks to determine which plan to assign
 */
export function getPlanFromPriceId(priceId: string): PlanType | null {
  const mapping = PRICE_MAPPINGS[priceId];
  return mapping?.plan || null;
}

/**
 * Get all currently active price IDs for checkout
 */
export function getActivePriceIds(): string[] {
  return [...activePriceIds];
}

/**
 * Get price mapping details for a specific price ID
 */
export function getPriceMappingDetails(priceId: string): PriceMapping | null {
  return PRICE_MAPPINGS[priceId] || null;
}

/**
 * Get all available pricing options for the frontend
 * Filters based on what's currently active
 */
export function getAvailablePricing() {
  return Object.values(ACTIVE_PRICE_MAPPINGS)
    .filter(mapping => mapping.listed !== false)
    .sort((a, b) => a.amount - b.amount);
}

export function isYouTubeThumbnailFounderPriceId(priceId: string): boolean {
  return (
    Boolean(getStripePriceIds().youtubeThumbnailsFounderMonthly) &&
    priceId === getStripePriceIds().youtubeThumbnailsFounderMonthly
  );
}

export function isMaxPlanEnabled(): boolean {
  return publicEnv.NEXT_PUBLIC_FEATURE_MAX_PLAN === 'true';
}

export function isMaxPriceId(priceId: string): boolean {
  return getPlanFromPriceId(priceId) === 'max';
}

/**
 * Validate that all required environment variables are set
 */
export function validateStripeConfig(): {
  isValid: boolean;
  missingVars: string[];
} {
  const requiredVars = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'];

  const missingVars = requiredVars.filter(
    varName => !env[varName as keyof typeof env]
  );

  if (!publicEnv.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
    missingVars.push('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY');
  }

  // Pro tier is the primary paid product — must be configured
  if (!getStripePriceIds().artistVisibilityProMonthly) {
    missingVars.push('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY');
  }

  return {
    isValid: missingVars.length === 0,
    missingVars,
  };
}

/** Existing paid subscribers retain established sends; new/unknown prices never inherit them. */
export function isLegacyFanSendPrice(
  priceId: string | null | undefined
): boolean {
  if (!priceId || ACTIVE_PRICE_MAPPINGS[priceId]) return false;
  const legacy = LEGACY_PRICE_MAPPINGS[priceId];
  // A retired price of the current offer never carried fan sends.
  return Boolean(legacy && !legacy.offerCapabilities);
}
