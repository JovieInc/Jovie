import type { Metadata } from 'next';
import { DSP_LINKS_COPY } from '@/data/dspLinksCopy';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { DSP_LINKS_SEO } from '@/data/marketing/routeSeo';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { DspLinksLanding } from './DspLinksLanding';

export const metadata: Metadata = buildMarketingMetadata(DSP_LINKS_SEO);

const DSP_LINKS_SCHEMA = buildSoftwareSchema(DSP_LINKS_COPY.seo.description);

export default function DspLinksPage() {
  return (
    <>
      <script type='application/ld+json'>{DSP_LINKS_SCHEMA}</script>
      <DspLinksLanding />
    </>
  );
}
