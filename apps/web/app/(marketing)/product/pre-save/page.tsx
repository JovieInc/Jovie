import type { Metadata } from 'next';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { PRE_SAVE_SEO } from '@/data/marketing/routeSeo';
import { PRE_SAVE_COPY } from '@/data/preSaveCopy';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { PreSaveLanding } from './PreSaveLanding';

export const metadata: Metadata = buildMarketingMetadata(PRE_SAVE_SEO);

const PRE_SAVE_SCHEMA = buildSoftwareSchema(PRE_SAVE_COPY.seo.description);

export default function PreSavePage() {
  return (
    <>
      <script type='application/ld+json'>{PRE_SAVE_SCHEMA}</script>
      <PreSaveLanding />
    </>
  );
}
