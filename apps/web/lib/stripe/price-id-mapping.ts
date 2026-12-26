export const STRIPE_PRICE_ENV_KEYS = [
  'STRIPE_PRICE_FOUNDING_MONTHLY',
  'STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY',
  'STRIPE_PRICE_PRO_MONTHLY',
  'STRIPE_PRICE_PRO_ANNUAL',
  'STRIPE_PRICE_PRO_YEARLY',
  'STRIPE_PRICE_YOUTUBE_THUMBNAILS_FOUNDER_MONTHLY',
  'STRIPE_PRICE_GROWTH_MONTHLY',
  'STRIPE_PRICE_GROWTH_YEARLY',
  'STRIPE_PRICE_MAX_MONTHLY',
  'STRIPE_PRICE_MAX_YEARLY',
] as const;

export type StripePriceEnvKey = (typeof STRIPE_PRICE_ENV_KEYS)[number];

export interface StripePriceIds {
  readonly foundingMonthly?: string;
  readonly artistVisibilityProMonthly?: string;
  readonly proMonthly?: string;
  readonly proAnnual?: string;
  readonly proYearly?: string;
  readonly youtubeThumbnailsFounderMonthly?: string;
  readonly growthMonthly?: string;
  readonly growthYearly?: string;
  readonly maxMonthly?: string;
  readonly maxYearly?: string;
}

/**
 * Retired list prices for Jovie Pro and the price that replaced each one in the
 * SAME Stripe account. STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY may keep
 * naming a retired price: the build that carries the new amount also carries
 * the id that charges it, so the shown price and the charged price move in one
 * deploy and roll back in one. Price ids are public identifiers, not secrets.
 */
export const SUPERSEDED_PRO_PRICE_IDS: Readonly<Record<string, string>> = {
  // Live account, 2026-10-20 list price -> 2026-12-25 list price.
  price_1USkk3AAI1NrDqJSrdoP9BdJ: 'price_1TG8IVAAI1NrDqJS2VVD5S09',
  // Test account acct_1T1DV0ASl9B9udHv, the same change.
  price_1USkjzASl9B9udHvEYkZLYZp: 'price_1UqkkoASl9B9udHvBvv02mfO',
};

/** The current list price id for a configured id, following retirements. */
export function resolveCurrentProPriceId(
  configured: string | undefined
): string | undefined {
  let id = configured?.trim() || undefined;
  while (id && SUPERSEDED_PRO_PRICE_IDS[id]) id = SUPERSEDED_PRO_PRICE_IDS[id];
  return id;
}

export function getStripePriceIdsFromEnv(
  environment: Partial<Record<StripePriceEnvKey, string | undefined>>
): StripePriceIds {
  return {
    foundingMonthly: environment.STRIPE_PRICE_FOUNDING_MONTHLY,
    artistVisibilityProMonthly: resolveCurrentProPriceId(
      environment.STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY
    ),
    proMonthly: environment.STRIPE_PRICE_PRO_MONTHLY,
    proAnnual: environment.STRIPE_PRICE_PRO_ANNUAL,
    proYearly: environment.STRIPE_PRICE_PRO_YEARLY,
    youtubeThumbnailsFounderMonthly:
      environment.STRIPE_PRICE_YOUTUBE_THUMBNAILS_FOUNDER_MONTHLY,
    growthMonthly: environment.STRIPE_PRICE_GROWTH_MONTHLY,
    growthYearly: environment.STRIPE_PRICE_GROWTH_YEARLY,
    maxMonthly: environment.STRIPE_PRICE_MAX_MONTHLY,
    maxYearly: environment.STRIPE_PRICE_MAX_YEARLY,
  };
}

export const LEGACY_STRIPE_PRICE_IDS = {
  foundingMonthly: 'price_1T1DegAAI1NrDqJSTtjAwLBi',
  standardMonthly: 'price_1Sde6QRSmm9B6YB5F8V7suAG',
  standardYearly: 'price_1Sde6iRSmm9B6YB5PSxXPVdy',
  artistPresenceLimitedMonthly: 'price_1UFL1xAAI1NrDqJS0eIWHFMn',
  artistPresenceLimitedTestMonthly: 'price_1UEyImASl9B9udHv1kDNLG8C',
  proTwelveMonthly: 'price_1USkk3AAI1NrDqJSrdoP9BdJ',
  proTwelveTestMonthly: 'price_1USkjzASl9B9udHvEYkZLYZp',
} as const;
