import type { Metadata } from 'next';
import { LINK_ANALYTICS_COPY } from '@/data/linkAnalyticsCopy';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { LINK_ANALYTICS_SEO } from '@/data/marketing/routeSeo';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { LinkAnalyticsLanding } from './LinkAnalyticsLanding';

export const metadata: Metadata = buildMarketingMetadata(LINK_ANALYTICS_SEO);
export const revalidate = false;

const LINK_ANALYTICS_SCHEMA = buildSoftwareSchema(
  LINK_ANALYTICS_COPY.seo.description
);

export default function LinkAnalyticsPage() {
  return (
    <>
      <script type='application/ld+json'>{LINK_ANALYTICS_SCHEMA}</script>
      <LinkAnalyticsLanding />
    </>
  );
}
