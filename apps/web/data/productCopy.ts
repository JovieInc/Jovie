import { APP_ROUTES } from '@/constants/routes';
import { buildClaimProfileStartHref } from '@/data/marketingCtaIntents';

/**
 * /product marketing hero. Tim 2026-09-28: "Be found. Be understood." moved to
 * the homepage link-claim hero; /product took the former homepage line.
 */
export const PRODUCT_COPY = {
  seo: {
    title: 'Product',
    description:
      'Your work, your links, your next chapter. Together in your Jovie profile.',
  },
  hero: {
    kicker: 'Product',
    headline: 'Your living identity on the internet.',
    support: 'Your work, your links, your next chapter.',
    profile: {
      scenarioId: 'tim-white-profile-live-mobile',
      alt: 'A Jovie profile with the latest release first.',
    },
  },
  claimCard: {
    status: 'UNCLAIMED',
    domain: 'jov.ie/',
    handle: 'you',
    pathLabel: 'jov.ie/you',
    outcome: 'Claim the page that shows up when people search for you.',
    proof: 'Free · Spotify verified',
    cta: 'Claim',
  },
  pages: {
    shots: ['product-release-page-phone', 'product-profile-phone'],
  },
  close: {
    // Pen dClrT/DbI9f: two-line close headline with an explicit break. The
    // words name what the handle form does: claim (TRU-08), not search.
    headlineLine1: 'Claim your name',
    headlineLine2: 'on Jovie.',
  },
} as const;

export const PRODUCT_CLAIM_HREF = buildClaimProfileStartHref(
  PRODUCT_COPY.claimCard.handle
);

export const PRODUCT_PATH = APP_ROUTES.PRODUCT;
