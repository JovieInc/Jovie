import type { MarketingHeaderChromeNav } from '@/components/site/MarketingHeader';
import type {
  MarketingFooterColumn,
  MarketingFooterLink,
} from '@/data/marketingNavigation';
import type { SiteChrome } from './site-chrome';

// Apart from site-chrome.defaults.ts so that file stays literal data (the nav
// invariant parses it).

/** Serializable chrome props for the shared public shell. */
export interface ResolvedSiteChrome {
  readonly nav: MarketingHeaderChromeNav;
  readonly footerColumns: readonly MarketingFooterColumn[];
  readonly legalLinks: readonly MarketingFooterLink[];
}

const COMPARE_FOOTER_LINK = {
  href: '/compare',
  label: 'Compare',
  external: undefined,
} as const;

/**
 * Resolve published or default site chrome for the public shell.
 * Always keep /compare in the footer once unblocked (JOV-18212), even when an
 * older published `site-chrome/main` record omitted it.
 */
export function toResolvedSiteChrome(chrome: SiteChrome): ResolvedSiteChrome {
  const footerColumns = chrome.footer.columns.map(column => ({
    title: column.title,
    // A previously published record can still include the retired footer link.
    links: column.links
      .filter(link => link.href !== '/product/pre-save')
      .map(({ href, label }) => ({
        href,
        label,
        external: /^https?:\/\//i.test(href) || undefined,
      })),
  }));

  const hasCompare = footerColumns.some(column =>
    column.links.some(link => link.href === COMPARE_FOOTER_LINK.href)
  );
  if (!hasCompare && footerColumns.length > 0) {
    const resourcesIndex = footerColumns.findIndex(
      column => column.title.toLowerCase() === 'resources'
    );
    const targetIndex = resourcesIndex >= 0 ? resourcesIndex : 0;
    const target = footerColumns[targetIndex];
    if (target) {
      footerColumns[targetIndex] = {
        ...target,
        links: [...target.links, { ...COMPARE_FOOTER_LINK }],
      };
    }
  }

  return {
    nav: {
      primary: chrome.nav.primary.map(({ href, label }) => ({ href, label })),
      customers: chrome.nav.customers.map(({ href, label }) => ({
        href,
        label,
      })),
    },
    legalLinks: chrome.footer.legal.map(({ href, label }) => ({ href, label })),
    footerColumns,
  };
}
