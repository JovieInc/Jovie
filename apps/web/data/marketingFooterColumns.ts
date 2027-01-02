import { isNavigationEligiblePath } from '@/data/marketing/featureAvailability';
import type { MarketingFooterColumn } from '@/data/marketingNavigation';
import { DEFAULT_SITE_CHROME } from '@/lib/content-records/site-chrome.defaults';
import { toResolvedSiteChrome } from '@/lib/content-records/site-chrome.resolve';

const eligibleLinks = <T extends { href: string; external?: boolean }>(
  links: readonly T[]
): readonly T[] =>
  links.filter(link => link.external || isNavigationEligiblePath(link.href));

/**
 * The code-default footer: projected from the site-chrome content record's
 * seed. Kept out of marketingNavigation so the client header bundle does not
 * ship footer column data (JOV-18212).
 */
export const MARKETING_FOOTER_COLUMNS: readonly MarketingFooterColumn[] =
  toResolvedSiteChrome(DEFAULT_SITE_CHROME).footerColumns.map(column => ({
    title: column.title,
    links: eligibleLinks(column.links),
  }));
