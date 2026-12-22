import type { Metadata } from 'next';
import { ValuesPageContent } from '@/components/organisms/ValuesPageContent';
import { BASE_URL } from '@/constants/app';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { VALUES_SEO } from '@/data/marketing/routeSeo';
import { VALUES_COPY } from '@/data/valuesCopy';
import {
  buildBreadcrumbSchema,
  jsonLd,
  SCHEMA_IDS,
} from '@/lib/constants/schemas';

export const revalidate = false;

export const metadata: Metadata = buildMarketingMetadata(VALUES_SEO);

const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: 'Jovie', url: BASE_URL },
  { name: 'Values', url: `${BASE_URL}/values` },
]);

const WEBPAGE_SCHEMA = jsonLd({
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  '@id': `${BASE_URL}/values#webpage`,
  name: VALUES_COPY.metadataTitle,
  description: VALUES_COPY.metadataDescription,
  url: `${BASE_URL}/values`,
  inLanguage: 'en-US',
  isPartOf: { '@id': SCHEMA_IDS.website },
  about: { '@id': SCHEMA_IDS.organization },
});

export default function ValuesPage() {
  return (
    <>
      <script type='application/ld+json'>{WEBPAGE_SCHEMA}</script>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>
      <ValuesPageContent />
    </>
  );
}
