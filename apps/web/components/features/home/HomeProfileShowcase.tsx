'use client';

import Image from 'next/image';
import { type ReactNode, useEffect, useRef } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import type {
  ProfilePrimaryTab,
  ProfileShowcaseStateId,
} from '@/features/profile/contracts';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';
import {
  buildProfileAccentCssVars,
  readProfileAccentTheme,
} from '@/lib/profile/profile-theme';
import { cn } from '@/lib/utils';
import { ProfileCompactSurface } from '../profile/templates/ProfileCompactSurface';
import { HomePhoneFrame } from './HomePhoneFrame';
import {
  HOMEPAGE_PROFILE_PREVIEW_ARTIST,
  HOMEPAGE_PROFILE_PREVIEW_CONTACTS,
  HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_ARTIST,
  HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_RELEASE,
  HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_SOCIAL_LINKS,
  HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_TOUR_DATES,
  HOMEPAGE_PROFILE_PREVIEW_PLAYLIST_FALLBACK,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS,
  HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES,
  HOMEPAGE_PROFILE_SHOWCASE_STATES,
} from './homepage-profile-preview-fixture';

export type HomeProfileShowcasePresentation =
  | 'full-phone'
  | 'beauty-shot'
  | 'drawer-crop'
  | 'featured-card-crop'
  | 'surface-card';

export type HomeProfileShowcaseOverlayMode = 'auto' | 'hidden' | 'only';

export type HomeProfileShowcaseCropAnchor =
  | 'center'
  | 'left'
  | 'right'
  | 'bottom';

interface HomeProfileShowcaseProps {
  readonly stateId: ProfileShowcaseStateId;
  readonly compact?: boolean;
  readonly className?: string;
  readonly phoneClassName?: string;
  readonly referenceImageSrc?: string;
  readonly presentation?: HomeProfileShowcasePresentation;
  readonly overlayMode?: HomeProfileShowcaseOverlayMode;
  readonly cropAnchor?: HomeProfileShowcaseCropAnchor;
  readonly hideJovieBranding?: boolean;
  readonly hideMoreMenu?: boolean;
}

const SHOWCASE_VIEWER_LOCATION = {
  latitude: 34.0522,
  longitude: -118.2437,
} as const;

function HomeProfileOverlayCard({
  stateId,
  mode,
}: Readonly<{
  stateId: ProfileShowcaseStateId;
  mode: 'absolute' | 'standalone';
}>) {
  const overlay = HOMEPAGE_PROFILE_SHOWCASE_STATES[stateId].previewOverlay;

  if (!overlay) {
    return null;
  }

  const shellClassName =
    mode === 'absolute'
      ? 'homepage-showcase-overlay-card homepage-showcase-overlay-card-absolute'
      : 'homepage-showcase-overlay-card homepage-showcase-overlay-card-standalone';

  if (overlay.kind === 'apple-pay') {
    return (
      <div
        aria-hidden='true'
        data-testid='homepage-overlay-apple-pay'
        className={cn(
          shellClassName,
          'homepage-showcase-overlay-card-apple-pay'
        )}
      >
        <div className='homepage-showcase-overlay-row'>
          <p className='homepage-showcase-overlay-title'>{overlay.title}</p>
          <span
            className='homepage-showcase-overlay-badge'
            data-tone='on-light'
          >
            Pay
          </span>
        </div>
        <p className='homepage-showcase-overlay-headline'>{overlay.body}</p>
        <div
          className='homepage-showcase-overlay-meta-row'
          data-tone='on-light'
        >
          <span>{overlay.accentLabel}</span>
          <span>Face ID</span>
        </div>
      </div>
    );
  }

  if (overlay.kind === 'thank-you') {
    return (
      <div
        aria-hidden='true'
        data-testid='homepage-overlay-thank-you'
        className={cn(
          shellClassName,
          'homepage-showcase-overlay-card-thank-you'
        )}
      >
        <span className='homepage-showcase-overlay-badge' data-tone='success'>
          {overlay.accentLabel}
        </span>
        <p className='homepage-showcase-overlay-headline'>{overlay.title}</p>
        <p className='homepage-showcase-overlay-body'>{overlay.body}</p>
        <div className='homepage-showcase-overlay-meta-row'>
          Take Me Over · Listen
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden='true'
      data-testid='homepage-overlay-email-preview'
      className={cn(shellClassName, 'homepage-showcase-overlay-card-email')}
    >
      <div className='homepage-showcase-overlay-row' data-align='start'>
        <div className='homepage-showcase-overlay-copy'>
          <p className='homepage-showcase-overlay-label' data-tone='info'>
            {overlay.accentLabel}
          </p>
          <p className='homepage-showcase-overlay-title'>{overlay.title}</p>
        </div>
        <div className='homepage-showcase-overlay-badge' data-tone='muted'>
          Email
        </div>
      </div>
      <p className='homepage-showcase-overlay-body'>{overlay.body}</p>
    </div>
  );
}

function getLatestRelease(stateId: ProfileShowcaseStateId) {
  if (stateId === 'mock-home') {
    return HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_RELEASE;
  }

  const state = HOMEPAGE_PROFILE_SHOWCASE_STATES[stateId];

  switch (state.latestReleaseKey) {
    case 'presave':
      return HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave;
    case 'live':
      return HOMEPAGE_PROFILE_PREVIEW_RELEASES.live;
    case 'none':
    default:
      return null;
  }
}

function getPreviewReleases(stateId: ProfileShowcaseStateId) {
  if (stateId === 'mock-home' || getLatestRelease(stateId) !== null) {
    return [...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES];
  }

  return [];
}

function getTourDates(stateId: ProfileShowcaseStateId) {
  switch (stateId) {
    case 'mock-home':
      return [...HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_TOUR_DATES];
    case 'playlist-fallback':
    case 'listen-fallback':
    case 'alerts-fallback':
    case 'events-empty':
      return [];
    default:
      return [...HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES];
  }
}

function getPreviewArtist(stateId: ProfileShowcaseStateId) {
  return stateId === 'mock-home'
    ? HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_ARTIST
    : HOMEPAGE_PROFILE_PREVIEW_ARTIST;
}

function getPreviewSocialLinks(stateId: ProfileShowcaseStateId) {
  return stateId === 'mock-home'
    ? [...HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_SOCIAL_LINKS]
    : [...HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS];
}

function getHeaderSocialLinksOverride(stateId: ProfileShowcaseStateId) {
  return stateId === 'mock-home'
    ? [...HOMEPAGE_PROFILE_PREVIEW_MOCK_HOME_SOCIAL_LINKS]
    : undefined;
}

function getFeaturedPlaylistFallback(stateId: ProfileShowcaseStateId) {
  return stateId === 'playlist-fallback'
    ? HOMEPAGE_PROFILE_PREVIEW_PLAYLIST_FALLBACK
    : null;
}

function getViewerLocation(stateId: ProfileShowcaseStateId) {
  return stateId === 'tour-nearby' ? SHOWCASE_VIEWER_LOCATION : undefined;
}

function shouldResolveNearbyTour(stateId: ProfileShowcaseStateId) {
  return stateId === 'tour-nearby';
}

function getPreviewActiveMode(
  stateId: ProfileShowcaseStateId
): ProfilePrimaryTab {
  const drawerView = HOMEPAGE_PROFILE_SHOWCASE_STATES[stateId].drawerView;

  switch (drawerView) {
    case 'listen':
    case 'subscribe':
    case 'tour':
      return drawerView;
    case 'menu':
      return 'profile';
    default:
      return 'profile';
  }
}

/** The real profile surface for one fixture state, filling its host frame. */
export function HomeProfileShowcaseSurface({
  stateId,
  hideJovieBranding,
  hideMoreMenu,
}: Readonly<{
  stateId: ProfileShowcaseStateId;
  hideJovieBranding: boolean;
  hideMoreMenu: boolean;
}>) {
  const state = HOMEPAGE_PROFILE_SHOWCASE_STATES[stateId];
  const artist = getPreviewArtist(stateId);
  const profileAccentStyle = buildProfileAccentCssVars(
    readProfileAccentTheme(artist.theme)
  );

  return (
    <div
      className='homepage-showcase-surface absolute inset-0'
      style={profileAccentStyle}
    >
      <ProfileCompactSurface
        dataTestId='homepage-profile-preview'
        renderMode='preview'
        presentation='embedded'
        artist={artist}
        socialLinks={getPreviewSocialLinks(stateId)}
        headerSocialLinksOverride={getHeaderSocialLinksOverride(stateId)}
        contacts={[...HOMEPAGE_PROFILE_PREVIEW_CONTACTS]}
        latestRelease={getLatestRelease(state.id)}
        profileSettings={{ showOldReleases: true }}
        featuredPlaylistFallback={getFeaturedPlaylistFallback(state.id)}
        genres={artist.genres ?? []}
        photoDownloadSizes={[]}
        pressPhotos={[]}
        allowPhotoDownloads={false}
        tourDates={getTourDates(state.id)}
        releases={getPreviewReleases(state.id)}
        viewerLocation={getViewerLocation(state.id)}
        resolveNearbyTour={shouldResolveNearbyTour(state.id)}
        showSubscriptionConfirmedBanner={state.showSubscriptionConfirmedBanner}
        drawerOpen={state.drawerView !== null}
        drawerView={state.drawerView ?? 'menu'}
        activeMode={getPreviewActiveMode(state.id)}
        onDrawerOpenChange={() => {}}
        onDrawerViewChange={() => {}}
        onModeSelect={() => {}}
        onBack={() => {}}
        onOpenMenu={() => {}}
        onPlayClick={() => {}}
        onShare={() => {}}
        profileHref={`/${artist.handle}`}
        artistProfilesHref={APP_ROUTES.ARTIST_PROFILES}
        isSubscribed={
          state.id === 'fans-confirmed' ||
          state.id === 'fans-song-alert' ||
          state.id === 'fans-show-alert' ||
          state.id === 'subscribe-done'
        }
        onTogglePref={() => {}}
        onUnsubscribe={() => {}}
        onManageNotifications={() => {}}
        onRegisterReveal={() => {}}
        onRevealNotifications={() => {}}
        previewNotificationsState={state.notifications}
        previewReleaseActionLabel={state.releaseActionLabel}
        hideJovieBranding={hideJovieBranding}
        hideMoreMenu={hideMoreMenu}
      />
    </div>
  );
}

export function HomeProfileShowcase({
  stateId,
  compact = false,
  className,
  phoneClassName,
  referenceImageSrc,
  presentation = 'full-phone',
  overlayMode = 'auto',
  cropAnchor = 'center',
  hideJovieBranding = false,
  hideMoreMenu = false,
}: Readonly<HomeProfileShowcaseProps>) {
  const reducedMotion = useReducedMotion();
  const inertRef = useRef<HTMLDivElement>(null);
  const shouldRenderSurface = overlayMode !== 'only';
  const shouldRenderOverlay =
    overlayMode !== 'hidden' &&
    HOMEPAGE_PROFILE_SHOWCASE_STATES[stateId].previewOverlay;

  useEffect(() => {
    const node = inertRef.current;
    if (!node) {
      return;
    }

    node.inert = true;
  }, []);

  let content: ReactNode = null;

  if (referenceImageSrc) {
    content = (
      <div
        className='homepage-showcase-reference'
        data-testid='homepage-mock-home-reference'
      >
        <Image
          src={referenceImageSrc}
          alt='Tim White mock home review'
          width={853}
          height={1844}
          className='homepage-showcase-reference-image marketing-rounded-frame'
        />
      </div>
    );
  } else if (presentation === 'full-phone' || presentation === 'beauty-shot') {
    content = (
      <HomePhoneFrame
        compact={compact}
        className={cn('homepage-showcase-phone-frame', phoneClassName)}
      >
        {shouldRenderSurface ? (
          <HomeProfileShowcaseSurface
            stateId={stateId}
            hideJovieBranding={hideJovieBranding}
            hideMoreMenu={hideMoreMenu}
          />
        ) : null}
        {shouldRenderOverlay ? (
          <HomeProfileOverlayCard stateId={stateId} mode='absolute' />
        ) : null}
      </HomePhoneFrame>
    );
  } else if (shouldRenderSurface) {
    content = (
      <div className='homepage-showcase-crop-viewport'>
        <div className='homepage-showcase-crop-surface'>
          <HomeProfileShowcaseSurface
            stateId={stateId}
            hideJovieBranding={hideJovieBranding}
            hideMoreMenu={hideMoreMenu}
          />
        </div>
        {shouldRenderOverlay ? (
          <HomeProfileOverlayCard stateId={stateId} mode='absolute' />
        ) : null}
      </div>
    );
  } else if (shouldRenderOverlay) {
    content = <HomeProfileOverlayCard stateId={stateId} mode='standalone' />;
  }

  return (
    <div
      ref={inertRef}
      aria-hidden='true'
      inert
      data-testid={`homepage-phone-state-${stateId}`}
      data-motion-mode={reducedMotion ? 'reduced' : 'default'}
      data-presentation={presentation}
      data-overlay-mode={overlayMode}
      data-crop-anchor={cropAnchor}
      className={cn(
        'homepage-showcase pointer-events-none w-full min-w-0 max-w-full select-none overflow-x-clip',
        reducedMotion ? 'motion-reduce' : 'motion-default',
        className
      )}
    >
      {content}
    </div>
  );
}
