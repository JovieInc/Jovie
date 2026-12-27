/**
 * Revenue-surface contract guard (JOV-7809).
 *
 * The $199 Jovie Pro upgrade screen shipped to founder dogfood as a
 * generic SaaS paywall: placeholder preview chrome, divergent plan naming
 * ("Jovie Pro" vs "Pro"), contradictory lifecycle copy
 * ("Start free, upgrade anytime" on an already-live free profile), and
 * feature-noun copy instead of outcomes. Nothing failed because no gate
 * covered these invariants.
 *
 * This guard fails CI when a registered revenue surface (paywalls, upgrade
 * drawers, checkout interstitials) regresses on:
 *   - plan naming sourced from canonical truth, never hand-written literals
 *   - lifecycle copy that contradicts the user's actual state
 *   - placeholder/broken preview content
 *   - prices rendered outside the canonical formatter
 *   - a missing primary upgrade CTA
 *
 * When you add a new revenue surface, register it in REVENUE_SURFACE_CONTRACTS
 * (sorted by path) so it inherits these checks.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { paywall, paywallFor } from '@/lib/billing/offer/paywall';
import { ARTIST_VISIBILITY_OFFER, PLAN_PRICES } from '@/lib/config/plan-prices';
import {
  ENTITLEMENT_REGISTRY,
  getEntitlements,
  PRICING_COMPARISON,
} from '@/lib/entitlements/registry';

const appRoot = resolve(__dirname, '../../..');

interface RevenueSurfaceContract {
  /** Source file relative to apps/web. */
  readonly path: string;
  /** The surface shows a checkout/upgrade CTA. */
  readonly hasUpgradeCta: boolean;
  /**
   * The user already has a live free profile when this surface renders.
   * On such surfaces, "start free"/trial lead-in copy is a contradiction.
   */
  readonly profileAlreadyLive: boolean;
  /** The surface renders a profile/identity preview. */
  readonly hasProfilePreview: boolean;
}

/**
 * Registered revenue surfaces. Keep sorted by path so concurrent PRs merge
 * cleanly.
 */
const REVENUE_SURFACE_CONTRACTS: readonly RevenueSurfaceContract[] = [
  {
    path: 'app/onboarding/checkout/OnboardingCheckoutClient.tsx',
    hasUpgradeCta: true,
    profileAlreadyLive: true,
    hasProfilePreview: true,
  },
  {
    path: 'components/molecules/UpgradeButton.tsx',
    hasUpgradeCta: true,
    profileAlreadyLive: false,
    hasProfilePreview: false,
  },
  {
    path: 'components/molecules/UsageLimitUpgradePrompt.tsx',
    hasUpgradeCta: true,
    profileAlreadyLive: false,
    hasProfilePreview: false,
  },
] as const;

/** Plan-name literals that must come from canonical truth, not JSX/copy. */
const HARDCODED_PLAN_NAME_PATTERNS = [
  /'Jovie Pro'/,
  /"Jovie Pro"/,
  />Jovie Pro</,
  /'Pro'/,
  /"Pro"/,
  />Pro</,
] as const;

/** Lifecycle copy forbidden on surfaces shown after the free profile is live. */
const CONTRADICTORY_LIFECYCLE_PATTERNS = [
  /start free/i,
  /try free/i,
  /sign up free/i,
] as const;

/** Placeholder / broken-preview markers that read as fake or unfinished. */
const PLACEHOLDER_PATTERNS = [
  /lorem ipsum/i,
  /placeholder/i,
  /\bTODO\b/,
  /'[?]'/,
  /"[?]"/,
  /'@'/,
  /"@"/,
] as const;

function readSurface(contract: RevenueSurfaceContract): string {
  return readFileSync(resolve(appRoot, contract.path), 'utf8');
}

describe('revenue-surface contract (JOV-7809)', () => {
  it('keeps one canonical plan name across offer truth and the entitlement registry', () => {
    expect(ARTIST_VISIBILITY_OFFER.pro.displayName).toBe('Jovie Pro');
    expect(ENTITLEMENT_REGISTRY.pro.marketing.displayName).toBe(
      ARTIST_VISIBILITY_OFFER.pro.displayName
    );
    expect(PLAN_PRICES.pro.monthly).toBe(
      ARTIST_VISIBILITY_OFFER.pro.monthlyUsd
    );
  });

  it('certifies every outcome claimed by the paid offer', () => {
    // The paid offer's outcome claims are the contract — revenue surfaces
    // must not invent capabilities beyond the registry. JOV-7794: the plan
    // tagline names certified capabilities; monitoring is internal-only.
    // The uncertified monitoring/agentic-fix outcomes were removed from the
    // offer (MVP pricing audit, 2026-10-29); none may come back.
    expect(ARTIST_VISIBILITY_OFFER.pro).not.toHaveProperty('outcomes');
    expect(ENTITLEMENT_REGISTRY.pro.marketing.tagline).toContain(
      'Take payments'
    );
    expect(ENTITLEMENT_REGISTRY.pro.marketing.tagline).not.toMatch(
      /monitoring/i
    );
  });

  describe.each(REVENUE_SURFACE_CONTRACTS.map(c => [c.path, c] as const))(
    'surface %s',
    (_path, contract) => {
      const source = readSurface(contract);

      it('never hardcodes plan display names — sources them from canonical truth', () => {
        for (const pattern of HARDCODED_PLAN_NAME_PATTERNS) {
          expect(
            source,
            `${contract.path} hardcodes a plan name matching ${pattern}; read it from getEntitlements()/ARTIST_VISIBILITY_OFFER instead`
          ).not.toMatch(pattern);
        }
        expect(source).toMatch(
          /entitlements\/registry|billing\/offer-truth|billing\/offer\/paywall|config\/plan-prices/
        );
      });

      it('never renders placeholder or broken preview content', () => {
        for (const pattern of PLACEHOLDER_PATTERNS) {
          expect(
            source,
            `${contract.path} contains placeholder/broken marker ${pattern}`
          ).not.toMatch(pattern);
        }
      });

      if (contract.profileAlreadyLive) {
        it('never contradicts the live-profile lifecycle ("start free" etc.)', () => {
          for (const pattern of CONTRADICTORY_LIFECYCLE_PATTERNS) {
            expect(
              source,
              `${contract.path} shows contradictory lifecycle copy ${pattern} to a user whose free profile is already live`
            ).not.toMatch(pattern);
          }
        });
      }

      if (contract.hasUpgradeCta) {
        it('renders a primary upgrade CTA bound to a checkout/upgrade handler', () => {
          if (source.includes('paywall.button')) {
            expect(source).toContain('onClick={handleCheckout}');
            expect(source).toContain('paywall.terms(price, interval)');
          } else {
            expect(source).toMatch(/(?:Upgrade to|Start for) \$/);
          }
        });
      }

      if (contract.hasProfilePreview) {
        it('renders real profile identity, never a fake handle', () => {
          // The preview must be fed by the actual profile: either the
          // profile props themselves or the shared artist-page preview,
          // which renders the live page template from the loaded profile.
          if (/OfferPreview/.test(source)) {
            const preview = readFileSync(
              resolve(appRoot, 'app/onboarding/checkout/OfferPreview.tsx'),
              'utf8'
            );
            expect(preview).toMatch(/previewArtistName\(artist\)/);
            expect(preview).toMatch(/artist.avatarUrl/);
          } else if (!/UpgradeProfilePreview/.test(source)) {
            expect(source).toMatch(/displayName/);
            expect(source).toMatch(/avatarUrl/);
          }
          expect(source).not.toMatch(/@\{?['"`]?\s*\}/);
        });
      }
    }
  );

  it('checkout renders price only through the canonical currency formatter', () => {
    const source = readFileSync(
      resolve(appRoot, 'app/onboarding/checkout/OnboardingCheckoutClient.tsx'),
      'utf8'
    );
    expect(source).toContain('formatAmountNoCents(currentAmount)');
    expect(source).not.toMatch(/\$\d+\/mo|\$199/);
  });

  it('checkout headline, support copy, and CTA share one name source', () => {
    const source = readFileSync(
      resolve(appRoot, 'app/onboarding/checkout/OnboardingCheckoutClient.tsx'),
      'utf8'
    );
    expect(source).toContain('paywall.name');
    expect(source).toContain('paywall.button');
    expect(paywall.name).toBe(ENTITLEMENT_REGISTRY.pro.marketing.displayName);
    expect(paywall.button).toContain(paywall.name);
    expect(paywall.onPlan).toContain(paywall.name);
  });
});

const checkoutClientSourcePath =
  'app/onboarding/checkout/OnboardingCheckoutClient.tsx';

describe('onboarding upgrade offer', () => {
  it('keeps the checkout button on neutral primary styling, with no boxes or accent', () => {
    const source = readFileSync(
      resolve(appRoot, checkoutClientSourcePath),
      'utf8'
    );
    const checkoutCtaSource = source.match(
      /<Button\s+[\s\S]*?onClick=\{handleCheckout\}[\s\S]*?<\/Button>/
    )?.[0];
    expect(checkoutCtaSource).toBeDefined();
    expect(checkoutCtaSource).toContain("variant='primary'");
    expect(checkoutCtaSource).not.toMatch(/bg-accent|variant='accent'/);
    expect(source).not.toMatch(
      /ContentSurfaceCard|AppShellFrame|linear-accent/
    );
  });

  it('reads prices, plan names and limits from their owners', () => {
    const source = readFileSync(
      resolve(appRoot, checkoutClientSourcePath),
      'utf8'
    );
    expect(source).not.toMatch(/Jovie Pro|\$\d|\b(?:180|90|70|30|15)\b/);
  });

  it('sells only differences from Free that the artist can use', () => {
    const pro = getEntitlements('pro').limits;
    const free = getEntitlements('free').limits;
    const badge = PRICING_COMPARISON.flatMap(group => group.features).find(
      row => row.name === 'Verified badge'
    );
    expect(badge).toMatchObject({ free: false, pro: true });
    expect(pro.analyticsRetentionDays).toBeGreaterThan(
      free.analyticsRetentionDays!
    );
    expect(pro.aiWeeklyMessageLimit).toBeGreaterThan(
      free.aiWeeklyMessageLimit!
    );
    const { lines } = paywallFor({
      releaseInWindow: true,
      canRequestBadge: true,
    });
    expect(lines).toContainEqual({
      id: 'messages',
      title: `${pro.aiWeeklyMessageLimit} AI chat messages a week`,
      detail: `Free gets ${free.aiWeeklyMessageLimit}`,
    });
  });

  it('has the purchase walks press the button the page renders', () => {
    // A typed-out label breaks only the walk that runs on staging after merge.
    const walks = resolve(appRoot, 'tests/e2e');
    const typedOut = readdirSync(walks, {
      recursive: true,
      withFileTypes: true,
    })
      .filter(entry => entry.isFile() && entry.name.endsWith('.ts'))
      .map(entry => resolve(entry.parentPath, entry.name))
      .filter(path => /name: '[^'\n]*\$\d/.test(readFileSync(path, 'utf8')));
    expect(typedOut).toEqual([]);
  });
});
