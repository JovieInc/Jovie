import Image from 'next/image';
import { AudienceOverview } from '@/components/features/dashboard/audience/AudienceOverview';
import { audienceDemoProps } from '@/components/features/dashboard/audience/AudienceOverview.fixtures';
import { LinkAnalyticsPanel } from '@/components/features/link-analytics/LinkAnalyticsPanel';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import { MarketingPrimaryCta } from '@/components/marketing/MarketingCenteredStageHero';
import {
  MarketingArtistClose,
  MarketingFeatureWide,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { MarketingHero } from '@/components/marketing/MarketingHero';
import { MarketingPageShell } from '@/components/marketing/MarketingPageShell';
import { BASE_URL, PUBLIC_DISPLAY_HOST } from '@/constants/domains';
import { LINK_ANALYTICS_COPY } from '@/data/linkAnalyticsCopy';
import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { demoArtistColourCover } from '@/lib/demo-artist-releases';
import { FeatureReleaseHeader } from '../FeatureReleaseHeader';
import { ShareMenuShowcaseView } from '../utm-links/ShareMenuShowcaseView';
import { getShareMenuPreview } from '../utm-links/share-menu-preview';
import './LinkAnalyticsLanding.css';

const OWNER =
  'apps/web/app/(marketing)/product/link-analytics/LinkAnalyticsLanding.tsx';
const COVER = demoArtistColourCover('slowWeather', 'pink');
export const LINK_ANALYTICS_QR_URL = new URL(
  LINK_ANALYTICS_COPY.qr.path,
  BASE_URL
).href;
export const LINK_ANALYTICS_QR_SIZE = 240;

export function LinkAnalyticsLanding({ qrSrc }: Readonly<{ qrSrc: string }>) {
  const copy = LINK_ANALYTICS_COPY;
  const claim = getClaimProfileIntent();

  return (
    <MarketingPageShell className='story-feature story-link-analytics bg-base text-primary-token'>
      <MarketingHero
        variant='unstyled'
        className='story-feature-hero'
        headingId='link-analytics-title'
        testId='marketing-section-hero'
        sectionVariant='centered-stage'
        sectionOwner={OWNER}
      >
        <ImageryStage
          src='/img/marketing-backdrops/link-analytics-open.webp'
          width={2880}
          height={1760}
          alt=''
          priority
          unoptimized
          className='story-feature-art'
        />
        <MarketingWords
          headingId='link-analytics-title'
          title={copy.headline}
          support={copy.support}
          hero
        />
        <div className='story-feature-action'>
          <MarketingPrimaryCta primaryCta={claim} />
        </div>
        <div
          data-testid='link-analytics-panel'
          className='story-feature-panel story-link-analytics__metrics marketing-rounded-frame border border-subtle bg-surface-0'
        >
          <FeatureReleaseHeader coverSrc={COVER} />
          <LinkAnalyticsPanel />
        </div>
      </MarketingHero>
      <MarketingFeatureWide
        headingId='link-analytics-share-title'
        owner={OWNER}
        variant='wide-under'
        {...copy.share}
      >
        <div className='story-feature-panel story-link-analytics__share marketing-rounded-frame border border-subtle bg-surface-0'>
          <ShareMenuShowcaseView
            release={{ ...FEATURE_DEMO_RELEASE, coverSrc: COVER }}
            columns={getShareMenuPreview().slice(1)}
            compact
          />
        </div>
      </MarketingFeatureWide>
      <MarketingFeatureWide
        headingId='link-analytics-qr-title'
        owner={OWNER}
        variant='wide-under'
        title={copy.qr.title}
        support={copy.qr.support}
      >
        <figure className='story-link-analytics__qr marketing-rounded-frame border border-subtle bg-surface-0'>
          <figcaption className='mb-3 text-sm text-secondary-token'>
            {PUBLIC_DISPLAY_HOST}
            {copy.qr.path}
          </figcaption>
          <Image
            src={qrSrc}
            alt={LINK_ANALYTICS_QR_URL}
            width={LINK_ANALYTICS_QR_SIZE}
            height={LINK_ANALYTICS_QR_SIZE}
            unoptimized
          />
        </figure>
      </MarketingFeatureWide>
      <MarketingFeatureWide
        headingId='link-analytics-audience-title'
        owner={OWNER}
        variant='wide-under'
        {...copy.audience}
      >
        <div className='story-feature-panel story-feature-panel--wide story-link-analytics__audience marketing-rounded-frame border border-subtle bg-surface-0'>
          <AudienceOverview {...audienceDemoProps().overview} />
        </div>
      </MarketingFeatureWide>
      <MarketingArtistClose
        owner={OWNER}
        words={{ headingId: 'link-analytics-close-title', ...copy.close }}
        action={<MarketingPrimaryCta primaryCta={claim} />}
        backdrop={
          <ImageryStage
            src='/img/marketing-backdrops/link-analytics-close.webp'
            width={2880}
            height={1400}
            alt=''
            unoptimized
            className='story-feature-art'
          />
        }
      />
    </MarketingPageShell>
  );
}
