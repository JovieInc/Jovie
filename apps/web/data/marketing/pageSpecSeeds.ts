import { APP_ROUTES } from '@/constants/routes';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import type { PageSpec } from '@/lib/content-records/page-spec';

/**
 * Seeded page-spec records for marketing routes on the canonical assembler.
 * Keys match `page-spec/<key>` content records and `PAGE_SPEC_ROUTES` slugs.
 */

function buildCompareIndexSpec(): PageSpec {
  const items = getComparisonSlugs().flatMap(slug => {
    const data = getComparison(slug);
    if (!data) return [];
    return [
      {
        id: slug,
        title: data.competitor,
        body: data.heroSubheadline,
        href: `${APP_ROUTES.COMPARE}/${slug}`,
      },
    ];
  });

  return {
    meta: {
      title: 'Compare',
      description:
        'See how Jovie compares with the tools musicians already use to share music.',
    },
    sections: [
      {
        id: 'hero',
        type: 'hero',
        background: 'base',
        title: 'Compare Jovie',
        body: 'Side-by-side comparisons of Jovie and the tools musicians already know. Pick a product to see how features, fit, and pricing differ.',
      },
      {
        id: 'comparisons',
        type: 'feature-list',
        background: 'raised',
        title: 'Comparisons',
        items,
      },
      {
        id: 'explore',
        type: 'feature-list',
        background: 'base',
        title: 'Explore Jovie',
        items: [
          {
            id: 'pricing',
            title: 'Pricing',
            body: 'See what Jovie costs and what ships on the free profile.',
            href: APP_ROUTES.PRICING,
            icon: 'credit-card',
          },
          {
            id: 'product',
            title: 'Product',
            body: 'Smart links, releases and the profile musicians share.',
            href: APP_ROUTES.PRODUCT,
            icon: 'music',
          },
        ],
      },
      {
        id: 'close',
        type: 'cta',
        mode: 'link',
        background: 'base',
        title: 'Start with your profile',
        body: 'Claim your page on Jovie and share one link for every release.',
        cta: { label: 'Find yourself', href: APP_ROUTES.START },
      },
    ],
  };
}

export const PAGE_SPEC_ROUTE_MAP: Readonly<Record<string, string>> = {
  compare: APP_ROUTES.COMPARE,
};

export const PAGE_SPEC_SEED_DEFAULTS: Readonly<Record<string, PageSpec>> = {
  compare: buildCompareIndexSpec(),
};
