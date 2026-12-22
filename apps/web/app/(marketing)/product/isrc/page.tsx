import type { Metadata } from 'next';
import { ISRC_COPY } from '@/data/isrcCopy';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { ISRC_SEO } from '@/data/marketing/routeSeo';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { IsrcLanding } from './IsrcLanding';

export const metadata: Metadata = buildMarketingMetadata(ISRC_SEO);

const ISRC_SCHEMA = buildSoftwareSchema(ISRC_COPY.seo.description);

export default function IsrcPage() {
  return (
    <>
      <script type='application/ld+json'>{ISRC_SCHEMA}</script>
      <IsrcLanding />
    </>
  );
}
