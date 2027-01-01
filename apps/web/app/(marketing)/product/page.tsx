import type { Metadata } from 'next';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { PRODUCT_SEO } from '@/data/marketing/routeSeo';
import { PRODUCT_COPY } from '@/data/productCopy';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { hasPublishedEngineeringStories } from '@/lib/engineering-publication';
import { ProductLanding } from './ProductLanding';

export const revalidate = false;

export const metadata: Metadata = buildMarketingMetadata(PRODUCT_SEO);

const PRODUCT_SCHEMA = buildSoftwareSchema(PRODUCT_COPY.seo.description);

export default async function ProductPage() {
  return (
    <>
      <script type='application/ld+json'>{PRODUCT_SCHEMA}</script>
      <ProductLanding
        showEngineering={await hasPublishedEngineeringStories()}
      />
    </>
  );
}
