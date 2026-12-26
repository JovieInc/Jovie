import { Button } from '@jovie/ui';
import { HomepageTrackedLink } from '@/components/homepage/HomepageTrackedLink';
import { MarketingFeatureHero } from '@/components/marketing/MarketingFeatureHero';
import { MarketingFeatureHeroBackdrop } from '@/components/marketing/MarketingFeatureHeroBackdrop';
import type { ArtistProfileLandingCopy } from '@/data/artistProfileCopy';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { ArtistProfileHeroProfile } from './ArtistProfileHeroProfile';
import './ArtistProfileHero.css';

interface ArtistProfileHeroProps {
  readonly hero: ArtistProfileLandingCopy['hero'];
}

/** The live profile on a phone, beside one headline and one action. */
export function ArtistProfileHero({ hero }: Readonly<ArtistProfileHeroProps>) {
  const claimIntent = getClaimProfileIntent();

  return (
    <MarketingFeatureHero
      kind='phone'
      headingId='artist-profile-hero-heading'
      owner='apps/web/components/marketing/artist-profile/ArtistProfileHero.tsx'
      title={hero.headline}
      support={hero.subhead}
      primaryCta={
        <Button asChild variant='primary' size='md'>
          <HomepageTrackedLink
            href={claimIntent.href}
            prefetch={resolveMarketingAuthPrefetch(claimIntent.href)}
            eventName={claimIntent.eventName}
            data-testid='homepage-primary-cta'
            data-primary-action='true'
            data-cta-sign-up='true'
          >
            {hero.ctaLabel}
          </HomepageTrackedLink>
        </Button>
      }
      quietLink={{ href: '#adaptive', label: hero.secondaryCtaLabel }}
      mediaTestId='artist-profile-hero-product'
      backdrop={<MarketingFeatureHeroBackdrop picture='white-building' />}
    >
      <ArtistProfileHeroProfile label={hero.productLabel} />
    </MarketingFeatureHero>
  );
}
