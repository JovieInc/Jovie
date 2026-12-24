import { MarketingFeatureHero } from '@/components/marketing';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import type { ArtistNotificationsLandingCopy } from '@/data/artistNotificationsCopy';
import { getProductShot } from '@/lib/screenshots/product-shots';

interface ArtistNotificationsHeroProps {
  readonly hero: ArtistNotificationsLandingCopy['hero'];
}

/** The shared phone hero, showing the profile with its sign-up sheet open. */
export function ArtistNotificationsHero({
  hero,
}: Readonly<ArtistNotificationsHeroProps>) {
  const signup = getProductShot('notifications-signup');

  return (
    <MarketingFeatureHero
      kind='phone'
      headingId='artist-notifications-hero-heading'
      owner='apps/web/components/marketing/artist-notifications/ArtistNotificationsHero.tsx'
      title={hero.headline}
      support={hero.subhead}
      primaryCta={{ href: hero.primaryCtaHref, label: hero.primaryCtaLabel }}
      quietLink={{ href: '#how-it-works', label: hero.quietLinkLabel }}
      mediaTestId='artist-notifications-hero-phone'
    >
      <ImageryStage
        src={signup.webp}
        alt={signup.alt}
        width={signup.width}
        height={signup.height}
        sizes='(min-width: 1024px) 430px, 318px'
        quality={85}
        priority
        className='block h-auto w-full'
      />
    </MarketingFeatureHero>
  );
}
