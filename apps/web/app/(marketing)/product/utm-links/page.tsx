import type { Metadata } from 'next';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { UTM_LINKS_SEO } from '@/data/marketing/routeSeo';
import { UTM_LINKS_COPY } from '@/data/utmLinksCopy';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { UtmLinksLanding } from './UtmLinksLanding';

export const metadata: Metadata = buildMarketingMetadata(UTM_LINKS_SEO);

const UTM_LINKS_SCHEMA = buildSoftwareSchema(UTM_LINKS_COPY.seo.description);

export default function UtmLinksPage() {
  return (
    <>
      <script type='application/ld+json'>{UTM_LINKS_SCHEMA}</script>
      <UtmLinksLanding />
    </>
  );
}
