import type { Metadata } from 'next';
import { ArtistProfileLandingRoute } from '@/components/marketing/artist-profile/ArtistProfileLandingRoute';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { resolveArtistProfilesHeroHeadline } from '@/lib/marketing/positioning-hero.server';
import { safeJsonLdStringify } from '@/lib/utils/json-ld';

export const revalidate = false;

const ARTIST_PROFILES_TITLE = ARTIST_PROFILE_COPY.seo.title;
const ARTIST_PROFILES_OG_TITLE = `Artist Profiles | ${APP_NAME}`;
const ARTIST_PROFILES_DESCRIPTION = ARTIST_PROFILE_COPY.seo.description;
const ARTIST_PROFILES_URL = `${BASE_URL}${APP_ROUTES.ARTIST_PROFILES}`;
const ARTIST_PROFILES_OG_IMAGE = `${BASE_URL}/og/default.png`;

export const metadata: Metadata = {
  title: ARTIST_PROFILES_TITLE,
  description: ARTIST_PROFILES_DESCRIPTION,
  keywords: [...ARTIST_PROFILE_COPY.seo.keywords],
  alternates: {
    canonical: ARTIST_PROFILES_URL,
  },
  openGraph: {
    title: ARTIST_PROFILES_OG_TITLE,
    description: ARTIST_PROFILES_DESCRIPTION,
    url: ARTIST_PROFILES_URL,
    siteName: APP_NAME,
    type: 'website',
    images: [
      {
        url: ARTIST_PROFILES_OG_IMAGE,
        secureUrl: ARTIST_PROFILES_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: ARTIST_PROFILES_TITLE,
        type: 'image/png',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: ARTIST_PROFILES_OG_TITLE,
    description: ARTIST_PROFILES_DESCRIPTION,
    images: [ARTIST_PROFILES_OG_IMAGE],
    creator: COMPANY_IDENTITY.xHandle,
    site: COMPANY_IDENTITY.xHandle,
  },
};

export default async function ArtistProfilesPage() {
  const positioningHero = await resolveArtistProfilesHeroHeadline();

  return (
    <>
      <script type='application/ld+json'>
        {safeJsonLdStringify({
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          '@id': `${ARTIST_PROFILES_URL}#webpage`,
          url: ARTIST_PROFILES_URL,
          name: ARTIST_PROFILES_TITLE,
          description: ARTIST_PROFILES_DESCRIPTION,
          isPartOf: {
            '@type': 'WebSite',
            '@id': `${BASE_URL}/#website`,
            url: BASE_URL,
            name: APP_NAME,
          },
        })}
      </script>
      <ArtistProfileLandingRoute
        logoPlacement={{ page: '/artist-profiles' }}
        positioningHero={positioningHero}
      />
    </>
  );
}
