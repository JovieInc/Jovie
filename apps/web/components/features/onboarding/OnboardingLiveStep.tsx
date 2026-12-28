'use client';

import { Button } from '@jovie/ui';
import { Ellipsis, Share } from 'lucide-react';
import Image from 'next/image';
import './OnboardingSaveStep.css';
import NextLink from 'next/link';
import { lazy, Suspense, useEffect, useId } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { getProfileUrl } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { useShareLink } from '@/hooks/useShareLink';
import { track } from '@/lib/analytics';
import { trackSetupOnce } from '@/lib/analytics/signup-funnel-client';
import {
  previewArtistName,
  toPreviewArtistRecord,
  type UpgradePreview,
} from '@/lib/billing/upgrade-preview';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { useOnboardingCheckoutReturn } from '@/lib/onboarding/use-onboarding-checkout-return';
import {
  OnboardingStepFrame,
  OnboardingStepHeading,
} from './OnboardingStepFrame';

export interface OnboardingLiveStepProps {
  /** The artist's own page, with their real releases. */
  readonly preview: UpgradePreview;
  /** False while the page stays private until we confirm who they are. */
  readonly live: boolean;
  /** Where Done goes. */
  readonly doneHref: string;
}

/**
 * Step 4 of setup (JOV-17962): their real page in a phone, and the two things
 * to do with it. It says "live" only when the page is public.
 */
export function OnboardingLiveStep({
  preview,
  live,
  doneHref,
}: OnboardingLiveStepProps) {
  const headingId = useId();
  const { share, copied } = useShareLink();
  useOnboardingCheckoutReturn(APP_ROUTES.START);
  useEffect(() => {
    trackSetupOnce({ step: 'page_shown', reason: live ? undefined : 'held' });
  }, [live]);
  const { username } = preview.artist;
  const name = previewArtistName(preview.artist);

  const handleShare = async () => {
    const method = await share({
      title: name,
      url: getProfileUrl(username),
    });
    track('onboarding_page_shared', { method });
  };

  return (
    <OnboardingStepFrame
      leading={
        <Button
          asChild
          variant='ghost'
          size='sm'
          className='-ml-2.5 mt-2 shrink-0'
        >
          <NextLink href={doneHref} data-testid='onboarding-live-done'>
            Done
          </NextLink>
        </Button>
      }
    >
      <section
        aria-labelledby={headingId}
        className='flex min-h-0 flex-1 flex-col items-center overflow-y-auto overflow-x-clip'
        data-testid='onboarding-live-step'
        data-onboarding-step='live'
        data-live-state={live ? 'live' : 'pending'}
      >
        <div className='w-full shrink-0 px-4'>
          <OnboardingStepHeading
            id={headingId}
            title={live ? 'Your page is live' : 'Your page is ready'}
            detail={
              live ? (
                <span dir='ltr' className='break-all'>
                  {`jov.ie/${username}`}
                </span>
              ) : (
                'It goes live once we confirm it’s you'
              )
            }
          />
        </div>
        <div className='system-b-onboarding-live-actions'>
          {live ? (
            <>
              <Button type='button' className='min-w-28' onClick={handleShare}>
                {copied ? 'Link Copied' : 'Share It'}
              </Button>
              <Button asChild variant='ghost'>
                <NextLink href={`/${username}`} prefetch={false}>
                  Open Page
                </NextLink>
              </Button>
            </>
          ) : (
            <Button asChild>
              <NextLink href={CLAIM_STATUS_HREF}>Confirm It’s You</NextLink>
            </Button>
          )}
          <span role='status' className='sr-only'>
            {copied ? 'Link copied' : ''}
          </span>
        </div>
        <OnboardingPagePreview preview={preview} showReleases />
      </section>
    </OnboardingStepFrame>
  );
}

const ProfileSurfacePreview = lazy(async () => ({
  default: (await import('@/features/profile/ProfileSurfacePreview'))
    .ProfileSurfacePreview,
}));

export function OnboardingPagePreview({
  preview,
  showReleases = false,
  upgradeLabel,
}: Readonly<{
  preview: UpgradePreview;
  showReleases?: boolean;
  upgradeLabel?: string;
}>) {
  const { username } = preview.artist;
  const name = previewArtistName(preview.artist);
  if (showReleases && preview.releases.length) {
    return (
      <ErrorBoundary fallback={null}>
        <Suspense fallback={null}>
          <figure
            className='system-b-onboarding-live-phone overflow-hidden'
            data-testid={upgradeLabel ? 'upgrade-profile-preview' : undefined}
            data-catalog
          >
            <figcaption className='sr-only'>
              {upgradeLabel ?? `${name}’s page at jov.ie/${username}`}
            </figcaption>
            <div
              inert
              aria-hidden
              data-no-photo={!preview.artist.avatarUrl || undefined}
            >
              <ProfileSurfacePreview
                artist={toPreviewArtistRecord(preview.artist)}
                socialLinks={[]}
                latestRelease={preview.releases[0]}
                releases={preview.releases}
                profileHref={`/${username}`}
                hideHeaderSocialLinks
                dataTestId='onboarding-live-page'
              />
            </div>
          </figure>
        </Suspense>
      </ErrorBoundary>
    );
  }
  return (
    <figure
      className='system-b-onboarding-live-phone overflow-hidden'
      data-testid={upgradeLabel ? 'upgrade-profile-preview' : undefined}
    >
      <figcaption className='sr-only'>
        {upgradeLabel ?? `${name}’s page at jov.ie/${username}`}
      </figcaption>
      <div inert aria-hidden data-testid='onboarding-live-page'>
        <div className='absolute right-5 top-5 flex gap-5'>
          <Share size={18} />
          <Ellipsis size={18} />
        </div>
        {preview.artist.avatarUrl ? (
          <Image
            src={preview.artist.avatarUrl}
            alt=''
            width={80}
            height={80}
            className='absolute top-12 size-20 rounded-full object-cover'
            unoptimized
          />
        ) : null}
        <span
          dir='auto'
          className='max-w-full text-balance text-center text-2xl leading-8 tracking-tight wrap-anywhere'
        >
          {name}
        </span>
        <span
          dir='ltr'
          title={`jov.ie/${username}`}
          className='max-w-full truncate text-xs text-secondary-token'
        >
          <span>jov.ie/</span>
          {username}
        </span>
        <span className='onboarding-preview-updates'>Get Updates</span>
      </div>
    </figure>
  );
}
