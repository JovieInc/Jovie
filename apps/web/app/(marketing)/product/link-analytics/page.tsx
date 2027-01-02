import type { Metadata } from 'next';
import { LINK_ANALYTICS_COPY } from '@/data/linkAnalyticsCopy';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { LINK_ANALYTICS_SEO } from '@/data/marketing/routeSeo';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { generateQrCodeDataUrl } from '@/lib/utils/qr-code';
import {
  LINK_ANALYTICS_QR_SIZE,
  LINK_ANALYTICS_QR_URL,
  LinkAnalyticsLanding,
} from './LinkAnalyticsLanding';

export const metadata: Metadata = buildMarketingMetadata(LINK_ANALYTICS_SEO);
export const revalidate = false;

const LINK_ANALYTICS_SCHEMA = buildSoftwareSchema(
  LINK_ANALYTICS_COPY.seo.description
);

export default async function LinkAnalyticsPage() {
  const qrSrc = await generateQrCodeDataUrl(
    LINK_ANALYTICS_QR_URL,
    LINK_ANALYTICS_QR_SIZE
  );
  return (
    <>
      <script type='application/ld+json'>{LINK_ANALYTICS_SCHEMA}</script>
      <LinkAnalyticsLanding qrSrc={qrSrc} />
    </>
  );
}
