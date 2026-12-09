import type { Metadata } from 'next';
import { MarketingAssemblerPage } from '@/components/marketing/MarketingAssemblerPage';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import { marketingOgImage } from '@/data/marketingOgCards';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import { loadMarketingPageSpec } from '@/lib/marketing/loadMarketingPageSpec';
import { documentTitle } from '@/lib/seo/document-title';
import { safeJsonLdStringify } from '@/lib/utils/json-ld';

export const revalidate = false;

const RECORD_KEY = 'compare';
const COMPARE_URL = `${BASE_URL}${APP_ROUTES.COMPARE}`;

const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: APP_NAME, url: BASE_URL },
  { name: 'Compare', url: COMPARE_URL },
]);

const COMPARE_HUB_SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Compare Jovie',
  url: COMPARE_URL,
  itemListElement: getComparisonSlugs().flatMap((slug, index) => {
    const data = getComparison(slug);
    if (!data) return [];
    return [
      {
        '@type': 'ListItem',
        position: index + 1,
        item: {
          '@type': 'WebPage',
          name: `Jovie vs ${data.competitor}`,
          description: data.heroSubheadline,
          url: `${BASE_URL}${APP_ROUTES.COMPARE}/${slug}`,
        },
      },
    ];
  }),
};

export async function generateMetadata(): Promise<Metadata> {
  const spec = await loadMarketingPageSpec(RECORD_KEY);
  return {
    title: documentTitle(spec.meta.title),
    description: spec.meta.description,
    alternates: {
      canonical: COMPARE_URL,
    },
    openGraph: {
      title: `${spec.meta.title} | ${APP_NAME}`,
      description: spec.meta.description,
      url: COMPARE_URL,
      type: 'website',
      images: [marketingOgImage('compare')],
    },
    twitter: {
      card: 'summary_large_image',
      images: [marketingOgImage('compare').url],
    },
  };
}

/** marketing-assembler:page-spec */
export default function CompareIndexPage() {
  return (
    <>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>
      <script type='application/ld+json'>
        {safeJsonLdStringify(COMPARE_HUB_SCHEMA)}
      </script>
      <MarketingAssemblerPage recordKey={RECORD_KEY} />
    </>
  );
}
