import type { Metadata } from 'next';
import { ArtistNotificationsLanding } from '@/components/marketing/artist-notifications/ArtistNotificationsLanding';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { ARTIST_NOTIFICATIONS_SEO } from '@/data/marketing/routeSeo';

export const revalidate = false;

// No robots override: the capability is GA and publicly proof-authorized
// (data/product-truth/registry.ts), so the root layout's index/follow
// applies and the render agrees with the sitemap manifest (JOV-7277).
export const metadata: Metadata = buildMarketingMetadata({
  ...ARTIST_NOTIFICATIONS_SEO,
  twitterHandle: COMPANY_IDENTITY.xHandle,
});

export default function ArtistNotificationsPage() {
  return <ArtistNotificationsLanding copy={ARTIST_NOTIFICATIONS_COPY} />;
}
