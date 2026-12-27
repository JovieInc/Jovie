import { APP_ROUTES } from '@/constants/routes';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';

/** The href as React writes it into HTML. */
function linkMarker(href: string): string {
  return `href="${href.replaceAll('&', '&amp;')}"`;
}

/**
 * The two ways off /pricing, by where they lead and never by their words. A red
 * claim step holds every new sign-up, and a wording change on Dec 27 did that.
 */
export const M2_CLAIM_FREE_LINK = linkMarker(APP_ROUTES.START);
export const M2_CLAIM_PRO_LINK = linkMarker(getPublicPriceClaim('pro').ctaHref);
