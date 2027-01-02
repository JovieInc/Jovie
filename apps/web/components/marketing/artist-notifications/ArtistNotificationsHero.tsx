import { RealCapture } from '@/components/homepage/v3/RealCapture';
import { MarketingPrimaryCta } from '@/components/marketing/MarketingCenteredStageHero';
import {
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { MarketingHero } from '@/components/marketing/MarketingHero';
import type { ArtistNotificationsLandingCopy } from '@/data/artistNotificationsCopy';
import './ArtistNotificationsStory.css';

interface ArtistNotificationsHeroProps {
  readonly hero: ArtistNotificationsLandingCopy['hero'];
}

export function ArtistNotificationsHero({
  hero,
}: Readonly<ArtistNotificationsHeroProps>) {
  return (
    <MarketingHero
      variant='unstyled'
      sectionVariant='centered-stage'
      headingId='artist-notifications-hero-heading'
      sectionOwner='apps/web/components/marketing/artist-notifications/ArtistNotificationsHero.tsx'
      testId='marketing-section-hero'
      className='story-feature-hero an-story-hero'
    >
      <MarketingWords
        hero
        headingId='artist-notifications-hero-heading'
        title={hero.headline}
        support={hero.subhead}
      />
      <div className='story-feature-action'>
        <MarketingPrimaryCta
          primaryCta={{
            href: hero.primaryCtaHref,
            label: hero.primaryCtaLabel,
          }}
        />
      </div>
      <div
        className='an-story-hero-proof'
        data-testid='artist-notifications-hero-phone'
      >
        <MarketingPhoneFrame className='an-story-phone'>
          <RealCapture capture='signup' priority />
        </MarketingPhoneFrame>
      </div>
    </MarketingHero>
  );
}
