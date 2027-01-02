'use client';

// @coverage-via apps/web/components/marketing/artist-notifications/ArtistNotificationsLanding.test.tsx
import { useState } from 'react';
import { Banner } from '@/components/feedback/Banner';
import { RealCapture } from '@/components/homepage/v3/RealCapture';
import { MarketingPhoneFrame } from '@/components/marketing/MarketingFeatureLayouts';
import { getPreSaveReleaseAt } from '@/data/preSaveCopy';
import { describeJoinList } from '@/features/profile/artist-notifications-cta/notifications-flow-copy';
import { fanNotice } from '@/features/profile/SubscriptionConfirmedBanner';
import { ReleaseArtworkImage } from '@/features/release/ReleaseArtworkImage';
import { ReleaseCountdown } from '@/features/release/ReleaseCountdown';
import { SmartLinkProviderButton } from '@/features/release/SmartLinkProviderButton';
import { demoArtistColourCover, IVO_NAME } from '@/lib/demo-artist-releases';

const release = {
  title: 'Paper Satellites',
  artwork: demoArtistColourCover('paperSatellites', 'blue'),
};

export function ArtistNotificationsInboxProof() {
  return (
    <MarketingPhoneFrame className='an-story-phone an-story-profile'>
      <RealCapture capture='profile' priority />
      <div className='an-story-inbox'>
        <Banner
          {...fanNotice({
            view: 'pending',
            confirm: async () => {},
            resend: undefined,
          })}
        />
      </div>
    </MarketingPhoneFrame>
  );
}

export function ArtistNotificationsCountdown() {
  const [releaseDate] = useState(() => new Date(getPreSaveReleaseAt()));

  return (
    <MarketingPhoneFrame className='an-story-phone an-story-countdown'>
      <div
        role='img'
        aria-label={`${release.title} by ${IVO_NAME}: a release countdown and a Join the list button.`}
      >
        <div inert aria-hidden='true' className='space-y-3 px-5 pb-8 pt-5'>
          <ReleaseArtworkImage
            src={release.artwork}
            alt=''
            size={264}
            priority
            className='w-full'
          />
          <div className='text-center'>
            <p className='text-lg font-semibold leading-snug text-primary-token'>
              {release.title}
            </p>
            <p className='text-sm text-secondary-token'>{IVO_NAME}</p>
          </div>
          <div
            className='flex min-h-18 items-center justify-center rounded-xl border border-on-media/[0.08] bg-on-media/[0.05] px-4 py-3'
            data-testid='release-countdown'
          >
            <ReleaseCountdown releaseDate={releaseDate} compact />
          </div>
          <SmartLinkProviderButton
            primary
            label={describeJoinList(IVO_NAME).title}
          />
        </div>
      </div>
    </MarketingPhoneFrame>
  );
}
