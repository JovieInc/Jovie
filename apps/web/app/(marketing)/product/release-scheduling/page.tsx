import type { Metadata } from 'next';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { RELEASE_SCHEDULING_SEO } from '@/data/marketing/routeSeo';
import { RELEASE_SCHEDULING_COPY } from '@/data/releaseSchedulingCopy';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { ReleaseSchedulingLanding } from './ReleaseSchedulingLanding';

export const metadata: Metadata = buildMarketingMetadata(
  RELEASE_SCHEDULING_SEO
);

const RELEASE_SCHEDULING_SCHEMA = buildSoftwareSchema(
  RELEASE_SCHEDULING_COPY.seo.description
);

export default function ReleaseSchedulingPage() {
  return (
    <>
      <script type='application/ld+json'>{RELEASE_SCHEDULING_SCHEMA}</script>
      <ReleaseSchedulingLanding />
    </>
  );
}
