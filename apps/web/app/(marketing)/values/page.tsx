import type { Metadata } from 'next';
import { ValuesPageContent } from '@/components/organisms/ValuesPageContent';
import { BASE_URL } from '@/constants/app';
import { marketingOgImage } from '@/data/marketingOgCards';
import { VALUES_COPY } from '@/data/valuesCopy';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import { documentTitle } from '@/lib/seo/document-title';

export const revalidate = false;

export const metadata: Metadata = {
  title: documentTitle(VALUES_COPY.metadataTitle),
  description: VALUES_COPY.metadataDescription,
  keywords: [...VALUES_COPY.keywords],
  alternates: {
    canonical: `${BASE_URL}/values`,
  },
  openGraph: {
    title: VALUES_COPY.metadataTitle,
    description: VALUES_COPY.openGraphDescription,
    url: `${BASE_URL}/values`,
    type: 'website',
    images: [marketingOgImage('about')],
  },
  twitter: {
    card: 'summary_large_image',
    images: [marketingOgImage('about').url],
  },
};

const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: 'Jovie', url: BASE_URL },
  { name: 'Values', url: `${BASE_URL}/values` },
]);

export default function ValuesPage() {
  return (
    <>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>
      <ValuesPageContent />
    </>
  );
}
