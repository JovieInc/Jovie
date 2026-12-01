import { describe, expect, it } from 'vitest';
import { resolveMarketingHeaderPrimaryCta } from '@/components/site/MarketingHeader';
import { APP_ROUTES } from '@/constants/routes';
import { MARKETING_PAGE_CONTRACTS } from '@/data/marketing/pageContracts';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';

const HEADER_MANIFEST_ROUTES = Object.values(MARKETING_PAGE_CONTRACTS)
  .map(contract => contract.url)
  .filter(url => !url.endsWith('/*'));

describe('marketing header CTA consistency', () => {
  it('resolves one shared primary CTA across the route manifest', () => {
    const { label, href } = getClaimProfileIntent();
    expect(new URL(href, 'https://jov.ie').pathname).toBe('/start');
    for (const url of HEADER_MANIFEST_ROUTES) {
      if (url === APP_ROUTES.HOME) continue;
      expect(
        resolveMarketingHeaderPrimaryCta(url),
        `${url} header CTA`
      ).toEqual({ label, href });
    }
  });

  it('keeps the homepage header on the claim-profile action', () => {
    // Tim, 2026-11-12: "Switch it". The homepage header enters /start with
    // the shared claim-profile intent, like the hero and the close.
    const claim = getClaimProfileIntent();
    expect(resolveMarketingHeaderPrimaryCta(APP_ROUTES.HOME)).toEqual({
      label: claim.label,
      href: claim.href,
    });
  });

  it('aligns the artist-profiles contract and header', () => {
    for (const route of [
      '(marketing)/artist-profiles/page.tsx',
      '(marketing)/artist-profile/page.tsx',
    ] as const) {
      const contract = MARKETING_PAGE_CONTRACTS[route];
      expect(contract.primaryCta).toEqual(
        resolveMarketingHeaderPrimaryCta(contract.url)
      );
    }
  });
});
