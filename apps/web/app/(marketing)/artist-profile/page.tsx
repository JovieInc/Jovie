import type { Metadata } from 'next';
import { ArtistProfileLandingRoute } from '@/components/marketing/artist-profile/ArtistProfileLandingRoute';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import {
  brandedSocialTitle,
  buildMarketingMetadata,
} from '@/data/marketing/marketingMetadata';
import { ARTIST_PROFILE_SEO } from '@/data/marketing/routeSeo';

export const revalidate = false;

export const metadata: Metadata = buildMarketingMetadata({
  ...ARTIST_PROFILE_SEO,
  socialTitle: brandedSocialTitle('Artist Profiles'),
  twitterHandle: COMPANY_IDENTITY.xHandle,
});

export default function ArtistProfilePage() {
  return (
    <ArtistProfileLandingRoute logoPlacement={{ page: '/artist-profile' }} />
  );
}
