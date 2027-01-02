// @coverage-via apps/web/tests/unit/marketing/component-registry.test.ts
import { AudienceOverview } from '@/components/features/dashboard/audience/AudienceOverview';
import { audienceDemoProps } from '@/components/features/dashboard/audience/AudienceOverview.fixtures';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import { MarketingPrimaryCta } from '@/components/marketing/MarketingCenteredStageHero';
import {
  MarketingArtistClose,
  MarketingFeatureWide,
} from '@/components/marketing/MarketingFeatureLayouts';
import { MarketingPageShell } from '@/components/marketing/MarketingPageShell';
import type { ArtistNotificationsLandingCopy } from '@/data/artistNotificationsCopy';
import { ARTIST_NOTIFICATIONS_SECTION_TEST_IDS as ids } from '@/data/artistNotificationsPageOrder';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { IVO_NAME } from '@/lib/demo-artist-releases';
import { getFanSubscriptionVerifyEmail } from '@/lib/email/templates/fan-subscription';
import { ArtistNotificationsHero } from './ArtistNotificationsHero';
import {
  ArtistNotificationsCountdown,
  ArtistNotificationsInboxProof,
} from './ArtistNotificationsProductProof';

const OWNER =
  'apps/web/components/marketing/artist-notifications/ArtistNotificationsLanding.tsx';
const verification = getFanSubscriptionVerifyEmail({
  artistName: IVO_NAME,
  confirmUrl: 'about:blank',
});
const verificationPreview = verification.html.replaceAll(
  ' href="about:blank"',
  ''
);

export function ArtistNotificationsLanding({
  copy,
}: Readonly<{ copy: ArtistNotificationsLandingCopy }>) {
  const { story } = copy;

  return (
    <MarketingPageShell
      className='artist-notifications-landing story-feature bg-base text-primary-token'
      penContractId={MARKETING_PEN_CONTRACT_IDS.recipe.feature}
    >
      <div data-testid={ids.hero}>
        <ArtistNotificationsHero hero={copy.hero} />
      </div>
      <div data-testid={ids.email}>
        <MarketingFeatureWide
          headingId='artist-notifications-email-title'
          owner={OWNER}
          variant='wide-under'
          {...story.email}
        >
          <iframe
            className='an-story-email marketing-rounded-frame border border-subtle bg-surface-0'
            title={verification.subject}
            sandbox=''
            tabIndex={-1}
            srcDoc={verificationPreview}
          />
        </MarketingFeatureWide>
      </div>
      <div data-testid={ids.confirm}>
        <MarketingFeatureWide
          headingId='artist-notifications-confirm-title'
          owner={OWNER}
          variant='wide-under'
          {...story.confirm}
        >
          <ArtistNotificationsInboxProof />
        </MarketingFeatureWide>
      </div>
      <div data-testid={ids.countdown}>
        <MarketingFeatureWide
          headingId='artist-notifications-countdown-title'
          owner={OWNER}
          variant='wide-under'
          {...story.countdown}
        >
          <ArtistNotificationsCountdown />
        </MarketingFeatureWide>
      </div>
      <div data-testid={ids.audience}>
        <MarketingFeatureWide
          headingId='artist-notifications-audience-title'
          owner={OWNER}
          variant='wide-under'
          {...story.audience}
        >
          <div className='story-feature-panel story-feature-panel--wide marketing-rounded-frame border border-subtle bg-surface-0'>
            <AudienceOverview {...audienceDemoProps().overview} />
          </div>
        </MarketingFeatureWide>
      </div>
      <div data-testid={ids.close}>
        <MarketingArtistClose
          owner={OWNER}
          words={{
            headingId: 'artist-notifications-close-title',
            ...story.close,
          }}
          action={
            <MarketingPrimaryCta
              primaryCta={{
                href: copy.hero.primaryCtaHref,
                label: copy.hero.primaryCtaLabel,
              }}
            />
          }
          backdrop={
            <ImageryStage
              src='/img/marketing-backdrops/notifications-close.webp'
              width={2880}
              height={1440}
              alt=''
              loading='lazy'
              unoptimized
              className='story-feature-art'
            />
          }
        />
      </div>
    </MarketingPageShell>
  );
}
