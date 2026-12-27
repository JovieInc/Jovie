import * as Sentry from '@sentry/nextjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARTIST_VISIBILITY_OFFER } from '@/lib/config/plan-prices';

const missingPriceIssue = `No Stripe price IDs configured — checkout will reject all requests. Set STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY to the ${ARTIST_VISIBILITY_OFFER.pro.displayName} $${ARTIST_VISIBILITY_OFFER.pro.monthlyUsd}/month USD recurring price ID.`;

describe('Artist Visibility billing startup contract', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_fixture');
    vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'pk_test_fixture');
    vi.stubEnv(
      'STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY',
      'price_visibility'
    );
    vi.stubEnv('STRIPE_PRICE_PRO_MONTHLY', undefined);
    vi.stubEnv('STRIPE_PRICE_PRO_ANNUAL', undefined);
    vi.stubEnv('STRIPE_PRICE_PRO_YEARLY', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('accepts only the dedicated monthly price without requiring legacy Pro prices', async () => {
    const { validateStripeBillingConfig } = await import(
      './startup-validation'
    );
    const { getActivePriceIds, getPriceMappingDetails } = await import(
      './config'
    );

    expect(validateStripeBillingConfig()).toEqual({
      healthy: true,
      issues: [],
    });
    expect(getActivePriceIds()).toEqual(['price_visibility']);
    expect(getPriceMappingDetails('price_visibility')).toMatchObject({
      plan: 'pro',
      amount: 2000,
      currency: 'usd',
      interval: 'month',
    });
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it.each(['STRIPE_PRICE_PRO_ANNUAL', 'STRIPE_PRICE_PRO_YEARLY'])(
    'preserves legacy monthly and %s webhook semantics without offering them at checkout',
    async annualKey => {
      vi.stubEnv('STRIPE_PRICE_PRO_MONTHLY', 'price_old_monthly');
      vi.stubEnv(annualKey, 'price_old_annual');
      const { validateStripeBillingConfig } = await import(
        './startup-validation'
      );
      const { getActivePriceIds, getPriceMappingDetails } = await import(
        './config'
      );
      expect(validateStripeBillingConfig().healthy).toBe(true);
      expect(getActivePriceIds()).toEqual(['price_visibility']);
      expect(getPriceMappingDetails('price_old_monthly')).toMatchObject({
        plan: 'pro',
        amount: 3900,
        interval: 'month',
        legacy: true,
      });
      expect(getPriceMappingDetails('price_old_annual')).toMatchObject({
        plan: 'pro',
        amount: 37500,
        interval: 'year',
        legacy: true,
      });
    }
  );

  it.each(['production', 'preview', 'development'])(
    'reports the actionable missing price in %s even with legacy prices configured',
    async deployment => {
      vi.stubEnv('VERCEL_ENV', deployment);
      vi.stubEnv('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY', undefined);
      vi.stubEnv('STRIPE_PRICE_PRO_MONTHLY', 'price_old_monthly');
      vi.stubEnv('STRIPE_PRICE_PRO_YEARLY', 'price_old_yearly');
      const { validateStripeBillingConfig } = await import(
        './startup-validation'
      );
      const { getActivePriceIds } = await import('./config');
      const result = validateStripeBillingConfig();
      expect(result.healthy).toBe(false);
      expect(getActivePriceIds()).toEqual([]);
      expect(missingPriceIssue).toContain(
        `${ARTIST_VISIBILITY_OFFER.pro.displayName} $${ARTIST_VISIBILITY_OFFER.pro.monthlyUsd}/month`
      );
      expect(missingPriceIssue).not.toContain('$199');
      expect(result.issues).toEqual([
        'Missing Stripe env vars: STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY',
        missingPriceIssue,
      ]);
      expect(Sentry.captureMessage).toHaveBeenCalledTimes(
        deployment === 'development' ? 0 : 1
      );
      if (deployment !== 'development') {
        expect(Sentry.captureMessage).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            level: 'fatal',
            extra: expect.objectContaining({ activePriceIdCount: 0 }),
          })
        );
      }
    }
  );

  it('never swaps in another Stripe account price when the key and price modes disagree', async () => {
    // A key prefix says test or live, not which account owns a price, so a
    // mismatch stays in its own account (at that account's current price) and
    // checkout's Stripe price check rejects it.
    const TEST_TWELVE = 'price_1USkjzASl9B9udHvEYkZLYZp';
    const LIVE_TWELVE = 'price_1USkk3AAI1NrDqJSrdoP9BdJ';
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_fixture');
    vi.stubEnv('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY', TEST_TWELVE);
    const { getStripePriceIds } = await import('./price-ids');
    const { getActivePriceIds } = await import('./config');
    const { SUPERSEDED_PRO_PRICE_IDS } = await import('./price-id-mapping');

    const testCurrent = SUPERSEDED_PRO_PRICE_IDS[TEST_TWELVE];
    expect(getStripePriceIds().artistVisibilityProMonthly).toBe(testCurrent);
    expect(getActivePriceIds()).toEqual([testCurrent]);
    expect(getActivePriceIds()).not.toContain(LIVE_TWELVE);
    expect(getActivePriceIds()).not.toContain(
      SUPERSEDED_PRO_PRICE_IDS[LIVE_TWELVE]
    );
  });

  it.each([
    ['live', 'price_1USkk3AAI1NrDqJSrdoP9BdJ'],
    ['test', 'price_1USkjzASl9B9udHvEYkZLYZp'],
  ])(
    'charges the current %s list price while the setting names the retired one',
    async (_mode, retired) => {
      vi.stubEnv('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY', retired);
      const { getActivePriceIds, getPriceMappingDetails } = await import(
        './config'
      );
      const { LEGACY_STRIPE_PRICE_IDS, resolveCurrentProPriceId } =
        await import('./price-id-mapping');

      const current = resolveCurrentProPriceId(retired);
      expect(current).toMatch(/^price_[A-Za-z0-9]+$/);
      expect(getActivePriceIds()).toEqual([current]);
      expect(Object.values(LEGACY_STRIPE_PRICE_IDS)).not.toContain(current);
      // The retired id still maps to Pro at its own amount for whoever holds it.
      expect(getPriceMappingDetails(retired)).toMatchObject({
        plan: 'pro',
        amount: 1200,
      });
    }
  );

  it('still reports missing Stripe credentials when the offer price is configured', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', undefined);
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', undefined);
    vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', undefined);
    const { validateStripeBillingConfig } = await import(
      './startup-validation'
    );
    expect(validateStripeBillingConfig()).toEqual({
      healthy: false,
      issues: [
        'Missing Stripe env vars: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY',
      ],
    });
  });

  it('alerts once for unchanged failures across repeated validation calls', async () => {
    vi.stubEnv('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY', undefined);
    const { validateStripeBillingConfig } = await import(
      './startup-validation'
    );

    for (let attempt = 0; attempt < 5; attempt++) {
      const result = validateStripeBillingConfig();
      expect(result.healthy).toBe(false);
      expect(result.issues).toEqual([
        'Missing Stripe env vars: STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY',
        missingPriceIssue,
      ]);
    }

    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      expect.stringContaining('Stripe billing misconfigured at startup'),
      expect.objectContaining({ level: 'fatal' })
    );
  });

  it('re-alerts when the failure set changes between validation calls', async () => {
    vi.stubEnv('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY', undefined);
    const { validateStripeBillingConfig } = await import(
      './startup-validation'
    );

    validateStripeBillingConfig();
    validateStripeBillingConfig();

    // Env "changes between retries": credentials disappear too.
    vi.stubEnv('STRIPE_SECRET_KEY', undefined);
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', undefined);
    vi.stubEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', undefined);

    validateStripeBillingConfig();

    expect(Sentry.captureMessage).toHaveBeenCalledTimes(2);
    expect(Sentry.captureMessage).toHaveBeenLastCalledWith(
      `Stripe billing misconfigured at startup: Missing Stripe env vars: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY; ${missingPriceIssue}`,
      expect.objectContaining({ level: 'fatal' })
    );
  });

  it('re-alerts after recovery when the same failure returns', async () => {
    vi.stubEnv('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY', undefined);
    const { validateStripeBillingConfig } = await import(
      './startup-validation'
    );

    validateStripeBillingConfig();
    validateStripeBillingConfig();

    // Recovered (a fix landed between retries).
    vi.stubEnv(
      'STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY',
      'price_visibility'
    );
    expect(validateStripeBillingConfig().healthy).toBe(true);
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);

    // Same failure returns in the same process: alert again.
    vi.stubEnv('STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY', undefined);
    validateStripeBillingConfig();

    expect(Sentry.captureMessage).toHaveBeenCalledTimes(2);
  });
});
