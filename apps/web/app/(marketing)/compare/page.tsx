import type { Metadata } from 'next';
import { MarketingAssemblerPage } from '@/components/marketing/MarketingAssemblerPage';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { marketingOgImage } from '@/data/marketingOgCards';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import { loadMarketingPageSpec } from '@/lib/marketing/loadMarketingPageSpec';
import { documentTitle } from '@/lib/seo/document-title';
import { NOINDEX_FOLLOW_ROBOTS } from '@/lib/seo/noindex-metadata';

export const revalidate = false;

const RECORD_KEY = 'compare';

const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: APP_NAME, url: BASE_URL },
  { name: 'Compare', url: `${BASE_URL}${APP_ROUTES.COMPARE}` },
]);

export async function generateMetadata(): Promise<Metadata> {
  const spec = await loadMarketingPageSpec(RECORD_KEY);
  return {
    robots: NOINDEX_FOLLOW_ROBOTS,
    title: documentTitle(spec.meta.title),
    description: spec.meta.description,
    alternates: {
      canonical: `${BASE_URL}${APP_ROUTES.COMPARE}`,
    },
    openGraph: {
      title: `${spec.meta.title} | ${APP_NAME}`,
      description: spec.meta.description,
      url: `${BASE_URL}${APP_ROUTES.COMPARE}`,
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
      <MarketingAssemblerPage recordKey={RECORD_KEY} />
    </>
  );
}
