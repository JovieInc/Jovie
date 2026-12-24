'use client';

import { Button, IconButton, PlainButton, Switch } from '@jovie/ui';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  MoreHorizontal,
  Play,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { VerifiedBadge } from '@/components/atoms/VerifiedBadge';
import { FooterBranding } from '@/components/molecules/FooterBranding';
import { AboutSection } from '@/features/profile/AboutSection';
import { AlertsSettingsView } from '@/features/profile/AlertsSettingsView';
import { useArtistContacts } from '@/features/profile/artist-contacts-button/useArtistContacts';
import { ProfileInlineNotificationsCTA } from '@/features/profile/artist-notifications-cta/ProfileInlineNotificationsCTA';
import { describeUpdateTopics } from '@/features/profile/artist-notifications-cta/update-topics';
import type {
  ProfileMode,
  ProfilePrimaryTab,
  ProfileSurfacePresentation,
} from '@/features/profile/contracts';
import type { DrawerView } from '@/features/profile/ProfileUnifiedDrawer';
import { ProfileUnifiedDrawer } from '@/features/profile/ProfileUnifiedDrawer';
import {
  getPublicProfileHistoryServerSnapshot,
  getPublicProfileHistorySnapshot,
  resolveProfileSurfaceState,
  resolvePublicMusicSurface,
  shouldOfferPublicEventsDestination,
  subscribeToPublicProfileHistory,
} from '@/features/profile/profile-surface-state';
import { StaticListenInterface } from '@/features/profile/StaticListenInterface';
import { shouldShowTabBackChevron } from '@/features/profile/sibling-tabs';
import { ReleasesView } from '@/features/profile/views/ReleasesView';
import { useIsAuthenticated } from '@/hooks/useIsAuthenticated';
import { sortDSPsByGeoPopularity } from '@/lib/dsp';
import { formatEventDateParts } from '@/lib/events/date';
import type { ProfileAlertOptInVariant } from '@/lib/flags/contracts';
import { readArtistEmailReadyFromSettings } from '@/lib/notifications/artist-email';
import type { EntityMentionSegment } from '@/lib/profile/entity-mentions';
import {
  type BottomTabKey,
  getPermittedPublicProfileActions,
  getPermittedPublicProfileNavigation,
  resolvePublicProfileActiveDestination,
} from '@/lib/profile/route-config';
import { getProfileListeningDSPs } from '@/lib/profile-listening-dsps';
import { buildProfileShareContext } from '@/lib/share/context';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { cn } from '@/lib/utils';
import type { AvatarSize } from '@/lib/utils/avatar-sizes';
import {
  publicLinkAriaLabel,
  publicPlatformDisplayName,
  sanitizePublicHref,
} from '@/lib/utils/public-url';
import type { PublicContact } from '@/types/contacts';
import type { Artist, LegacySocialLink } from '@/types/db';
import type { NotificationContentType } from '@/types/notifications';
import type { PressPhoto } from '@/types/press-photos';
import type { PublicRelease } from '../releases/types';
import { DesktopSurfaceImage } from './DesktopSurfaceImage';
import { listenServiceProps } from './desktop-listen-services';
import {
  type ProfileBannerImage,
  resolveVerifiedProfileBanner,
} from './profile-desktop-banner';
import { formatMonth, formatReleaseMeta } from './profile-desktop-format';
import {
  DESKTOP_PROFILE_DESTINATION_ICONS,
  desktopProfileDestinationActivation,
} from './profile-desktop-navigation';
import { useOverlayAnchor } from './useOverlayAnchor';

// JOV-6201: reuse the 360px track at 1180px with min-w-0 on every desktop listen branch.
export const PROFILE_LISTEN_DESKTOP_GRID_CLASSNAME =
  'grid min-h-0 min-w-0 flex-none items-start gap-3.5 [@media(min-width:1180px)]:grid-cols-[minmax(0,1.3fr)_360px]';

export const PROFILE_LISTEN_RELEASES_COLUMN_CLASSNAME =
  'min-h-0 min-w-0 overflow-hidden isolate';

export const PROFILE_LISTEN_DSP_COLUMN_CLASSNAME = 'grid min-w-0 gap-3.5';

interface ProfileDesktopSurfaceProps {
  readonly presentation?: ProfileSurfacePresentation;
  readonly artist: Artist;
  readonly socialLinks: LegacySocialLink[];
  readonly contacts: PublicContact[];
  readonly showPayButton?: boolean;
  readonly latestRelease?: {
    readonly title: string;
    readonly slug: string;
    readonly artworkUrl: string | null;
    readonly releaseDate: Date | string | null;
    readonly revealDate?: Date | string | null;
    readonly releaseType: string;
  } | null;
  readonly profileSettings?: {
    readonly showOldReleases?: boolean;
  } | null;
  readonly alertOptInVariant?: ProfileAlertOptInVariant;
  /**
   * False while the per-user experiment assignment is still resolving.
   * Variant-dependent fan-capture CTAs stay inert until this is true so the
   * assigned control never morphs post-paint.
   */
  readonly visitorAssignmentResolved?: boolean;
  readonly allowFanCapture?: boolean;
  readonly genres?: string[] | null;
  readonly pressPhotos?: PressPhoto[];
  readonly allowPhotoDownloads?: boolean;
  /** Selected-credits segments for the About destination (JOV-6199). */
  readonly creditSegments?: readonly EntityMentionSegment[];
  readonly photoDownloadSizes?: AvatarSize[];
  readonly tourDates?: TourDateViewModel[];
  readonly viewerCountryCode?: string | null;
  readonly releases?: readonly PublicRelease[];
  readonly catalogLoadFailed?: boolean;
  readonly drawerOpen: boolean;
  readonly drawerView: DrawerView;
  readonly activeMode?: ProfileMode;
  readonly getPrimaryTabHref?: (tab: BottomTabKey) => string;
  readonly onModeSelect?: (mode: ProfilePrimaryTab) => void;
  readonly onAlertsModalClose?: () => void;
  readonly onDrawerOpenChange: (open: boolean) => void;
  readonly onDrawerViewChange: (view: DrawerView) => void;
  readonly onOpenMenu: () => void;
  readonly onPlayClick: () => void;
  readonly onBack?: () => void;
  readonly profileHref: string;
  readonly isSubscribed?: boolean;
  readonly contentPrefs?: Record<NotificationContentType, boolean>;
  readonly onTogglePref?: (key: NotificationContentType) => void;
  readonly onUnsubscribe?: () => void;
  readonly isUnsubscribing?: boolean;
  /** Fired once the desktop surface has mounted so the layout shell can
   *  retire the compact a11y tree (JOV-6434). */
  readonly onReady?: () => void;
  readonly onOpenReleaseCredits?: () => void;
  /** The surface is server-rendered inside the display:none desktop shell on
   *  mobile so cold desktop loads paint the real composition (JOV-6452). While
   *  hidden, portaled overlays (modal drawer, auto-open alerts) stay closed. */
  readonly overlaysEnabled?: boolean;
  /** Shared with the credits popover so both anchor to the Menu button. */
  readonly menuButtonRef?: React.RefObject<HTMLButtonElement | null>;
  /** JOV-8777: free public profiles carry the Jovie mark; opt-outs suppress it. */
  readonly hideJovieBranding?: boolean;
  /** A wide banner the artist set. Shown only when it is genuinely wide;
   *  otherwise the hero is the circular portrait (JOV-17937). */
  readonly banner?: ProfileBannerImage | null;
}

function formatDay(
  date: string | Date | null | undefined,
  timezone: string | null
) {
  return (
    formatEventDateParts({ startDate: date, timezone })?.day.padStart(2, '0') ??
    '—'
  );
}

// JOV-4429: each Tickets link needs a unique accessible name — tour lists
// often reuse one ticketing URL for every date, which otherwise renders as
// a duplicate CTA cluster to assistive tech and the copy-regression guard.
function ticketLinkLabel(tourDate: TourDateViewModel) {
  return `Tickets for ${tourDate.venueName} on ${formatMonth(tourDate.startDate, tourDate.timezone)} ${formatDay(tourDate.startDate, tourDate.timezone)}`;
}

function DesktopSurfaceCard({
  title,
  actionLabel,
  onAction,
  children,
  className,
  testId,
  flat = false,
}: Readonly<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
  className?: string;
  testId?: string;
  /** No surface: the content carries its own rows (no extra carding). */
  flat?: boolean;
}>) {
  return (
    <section
      className={cn(
        flat
          ? 'min-w-0 px-1'
          : 'min-w-0 rounded-2xl border border-subtle bg-on-media/3 p-5',
        className
      )}
      data-testid={testId}
    >
      <div className='mb-4 flex items-center justify-between gap-4'>
        <h2 className='text-balance text-base font-semibold tracking-tighter text-on-media'>
          {title}
        </h2>
        {actionLabel && onAction ? (
          <Button type='button' variant='ghost' size='sm' onClick={onAction}>
            <span>{actionLabel}</span>
            <ChevronRight className='ml-1.5 h-4 w-4' />
          </Button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function EventRow({
  tourDate,
  large = false,
}: Readonly<{ tourDate: TourDateViewModel; large?: boolean }>) {
  const place = [tourDate.city, tourDate.region].filter(Boolean).join(', ');
  return (
    <div
      className={cn(
        'grid items-center bg-on-media/3',
        large
          ? 'grid-cols-[68px_minmax(0,1fr)_auto] gap-4 rounded-3xl px-4 py-3'
          : 'grid-cols-[52px_minmax(0,1fr)_auto] gap-3 rounded-2xl px-3 py-2'
      )}
    >
      <div
        className={cn(
          'rounded-xl border border-subtle bg-on-media/8 px-2 text-center',
          large ? 'py-2' : 'py-1'
        )}
      >
        <div className='text-3xs font-semibold tracking-wide text-on-media/60'>
          {formatMonth(tourDate.startDate, tourDate.timezone)}
        </div>
        <div
          className={cn(
            'font-semibold leading-none tracking-[-0.05em] text-on-media',
            large ? 'mt-1 text-2xl' : 'mt-0.5 text-xl'
          )}
        >
          {formatDay(tourDate.startDate, tourDate.timezone)}
        </div>
      </div>
      <div className='min-w-0'>
        <p
          className={cn(
            'truncate font-medium tracking-[-0.03em] text-on-media',
            large ? 'text-xl' : 'text-lg'
          )}
        >
          {tourDate.venueName}
        </p>
        <p className='flex items-center gap-2 truncate text-sm text-on-media/50'>
          {large ? <MapPin className='h-4 w-4 shrink-0' /> : null}
          <span className='truncate'>{place}</span>
        </p>
      </div>
      {tourDate.ticketUrl ? (
        <a
          href={tourDate.ticketUrl}
          aria-label={ticketLinkLabel(tourDate)}
          className='inline-flex h-11 items-center rounded-full border border-glass-edge px-3 text-xs font-medium text-on-media/85 transition-colors duration-subtle hover:bg-on-media/5'
        >
          Tickets
        </a>
      ) : null}
    </div>
  );
}

function SupportRow({
  title,
  subtitle,
  testId,
  onClick,
}: Readonly<{
  title: string;
  subtitle: string;
  testId: string;
  onClick: React.MouseEventHandler<HTMLButtonElement>;
}>) {
  return (
    <PlainButton
      onClick={onClick}
      data-testid={testId}
      className='group flex min-h-14 w-full min-w-0 items-center justify-between gap-4 rounded-2xl p-2 text-left transition-colors duration-subtle hover:bg-on-media/5'
    >
      <span className='min-w-0'>
        <span className='block truncate text-base font-medium tracking-[-0.03em] text-on-media'>
          {title}
        </span>
        <span className='block truncate text-app text-on-media/45'>
          {subtitle}
        </span>
      </span>
      <ChevronRight className='size-4 shrink-0 text-on-media/40' aria-hidden />
    </PlainButton>
  );
}

function EmptySurfaceBlock({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className='flex min-h-14 items-center rounded-2xl bg-on-media/3 px-4 py-3 text-sm leading-6 text-on-media/55'>
      {children}
    </div>
  );
}

export function ProfileDesktopSurface({
  presentation = 'modal',
  artist,
  socialLinks,
  contacts,
  showPayButton = true,
  latestRelease,
  profileSettings,
  alertOptInVariant = 'button',
  visitorAssignmentResolved = true,
  allowFanCapture = true,
  genres,
  pressPhotos = [],
  allowPhotoDownloads = false,
  creditSegments,
  photoDownloadSizes = [],
  tourDates = [],
  viewerCountryCode,
  releases = [],
  catalogLoadFailed = false,
  drawerOpen,
  drawerView,
  activeMode = 'profile',
  getPrimaryTabHref,
  onModeSelect = () => {},
  onAlertsModalClose,
  onDrawerOpenChange,
  onDrawerViewChange,
  onOpenMenu,
  onPlayClick,
  onBack,
  profileHref,
  isSubscribed = false,
  contentPrefs = {
    newMusic: false,
    tourDates: false,
    merch: false,
    general: false,
  },
  onTogglePref = () => {},
  onUnsubscribe = () => {},
  isUnsubscribing = false,
  onReady,
  onOpenReleaseCredits,
  overlaysEnabled = true,
  menuButtonRef: menuButtonRefProp,
  hideJovieBranding = false,
  banner = null,
}: ProfileDesktopSurfaceProps) {
  const [isHydrated, setIsHydrated] = useState(false);
  useEffect(() => {
    setIsHydrated(true);
    onReady?.();
  }, [onReady]);
  const isSignedIn = useIsAuthenticated();
  const hasHistoryDestination = useSyncExternalStore(
    subscribeToPublicProfileHistory,
    getPublicProfileHistorySnapshot,
    getPublicProfileHistoryServerSnapshot
  );
  const showBackChevron = shouldShowTabBackChevron({
    mode: activeMode,
    hasHistoryDestination,
    isSignedIn,
  });
  const [notificationsPortalContainer, setNotificationsPortalContainer] =
    useState<HTMLDivElement | null>(null);
  const mergedDSPs = useMemo(
    () =>
      sortDSPsByGeoPopularity(
        getProfileListeningDSPs(artist, socialLinks),
        viewerCountryCode
      ),
    [artist, socialLinks, viewerCountryCode]
  );
  const hasTourDates = tourDates.length > 0;
  const hasEventsDestination = shouldOfferPublicEventsDestination(
    tourDates.length
  );
  const activePrimaryTab = resolvePublicProfileActiveDestination({
    mode: activeMode,
  });
  const visiblePrimaryTabs = getPermittedPublicProfileNavigation().filter(
    tab => tab.id !== 'tour' || hasEventsDestination
  );
  const canGetUpdates =
    getPermittedPublicProfileActions({
      fanCaptureEnabled: allowFanCapture,
    }).length > 0;
  const surfaceState = useMemo(
    () =>
      resolveProfileSurfaceState({
        artist,
        socialLinks,
        photoDownloadSizes,
        latestRelease,
        profileSettings,
        tourDates,
        releases,
        hasPlayableDestinations: mergedDSPs.length > 0,
        showPayButton,
        isSubscribed,
        activeSubtitle: 'Artist profile',
        viewerCountryCode,
        catalogLoadFailed,
      }),
    [
      artist,
      catalogLoadFailed,
      isSubscribed,
      latestRelease,
      mergedDSPs.length,
      photoDownloadSizes,
      profileSettings,
      releases,
      showPayButton,
      socialLinks,
      tourDates,
      viewerCountryCode,
    ]
  );
  const {
    heroImageUrl,
    heroSubtitle,
    latestVisibleRelease,
    visibleReleases,
    upcomingTourDates,
    primaryAction,
    visibleSocialLinks,
    hasTip,
    hasReleases,
    emptyState,
  } = surfaceState;
  // One Get Updates entry: hero primary when that is the action; otherwise the
  // support row under the work. Never both (JOV-14241).
  const showUpdatesRow = canGetUpdates && primaryAction.kind !== 'subscribe';
  const musicSurface = resolvePublicMusicSurface({
    releases: visibleReleases,
    hasPlayableDestinations: mergedDSPs.length > 0,
    catalogLoadFailed,
  });
  const { menuButtonRef, anchorRef, lastTriggerRef } =
    useOverlayAnchor(menuButtonRefProp);
  const openDrawerFrom = (trigger: HTMLElement, view: DrawerView) => {
    lastTriggerRef.current = trigger;
    onDrawerViewChange(view);
  };
  const shareContext = useMemo(
    () =>
      buildProfileShareContext({
        username: artist.handle,
        artistName: artist.name,
        avatarUrl: heroImageUrl,
      }),
    [artist.handle, artist.name, heroImageUrl]
  );
  const { primaryChannel, isEnabled: hasContacts } = useArtistContacts({
    contacts,
    artistHandle: artist.handle,
  });
  // The artist-email opt-in row should only appear when the artist has wired
  // up an email destination AND the visitor has actually subscribed —
  // otherwise the toggle is meaningless and confuses unsubscribed visitors.
  const artistEmailReady = readArtistEmailReadyFromSettings(artist.settings);
  const showArtistEmailRow = isSubscribed && artistEmailReady;
  const PrimaryActionIcon = primaryAction.kind === 'tour' ? CalendarDays : Play;
  let primaryActionElement: React.ReactNode;
  if (primaryAction.kind === 'subscribe') {
    primaryActionElement = canGetUpdates ? (
      visitorAssignmentResolved ? (
        <ProfileInlineNotificationsCTA
          artist={artist}
          portalContainer={notificationsPortalContainer}
          variant='hero'
          presentation='modal'
          experimentVariant={alertOptInVariant}
          onManageNotifications={() => onModeSelect('subscribe')}
        />
      ) : (
        <Button
          type='button'
          variant='primary'
          size='marketing'
          disabled
          aria-busy='true'
          data-testid='profile-desktop-subscribe-resolving'
        >
          {primaryAction.label}
        </Button>
      )
    ) : null;
  } else {
    const primaryActionContent = (
      <>
        <PrimaryActionIcon
          className={cn(
            'h-4 w-4',
            primaryAction.kind === 'listen' && 'fill-current'
          )}
        />
        {primaryAction.label}
      </>
    );
    primaryActionElement = (
      <Button
        {...(primaryAction.href
          ? { asChild: true }
          : {
              type: 'button' as const,
              onClick: () => onModeSelect(primaryAction.mode),
            })}
        variant='primary'
        size='marketing'
      >
        {primaryAction.href ? (
          <a href={primaryAction.href}>{primaryActionContent}</a>
        ) : (
          primaryActionContent
        )}
      </Button>
    );
  }

  const verifiedBanner = resolveVerifiedProfileBanner(banner);
  const hasAside = showUpdatesRow || hasTip || hasEventsDestination;
  const leadRelease = visibleReleases[0];
  // The newest release leads; the rest are rows. Events take the space of
  // the extra rows so the column still fits a 1280x720 fold.
  const workRows = visibleReleases.slice(1, hasEventsDestination ? 2 : 4);
  const releaseHref = (slug: string | null | undefined) =>
    slug ? `/${artist.handle}/${slug}` : undefined;
  const leadReleaseHref = releaseHref(leadRelease?.slug);

  const homeOverview = (
    <div
      className='flex min-h-0 min-w-0 flex-none flex-col gap-8'
      data-testid='profile-desktop-home-overview'
    >
      {/* Adaptive hero (Tim, 2026-12-23, JOV-17937): people are circular,
          artwork is square. A verified wide banner fills the container;
          without one the hero is a circular portrait beside the name, never
          a portrait cropped into a banner. Nothing sits on the photo
          (DESIGN.md: never cover a face or a person). */}
      <header
        className='flex min-w-0 flex-col gap-6'
        data-testid='profile-desktop-identity'
        data-hero={verifiedBanner ? 'banner' : 'portrait'}
      >
        {verifiedBanner ? (
          <div
            className='relative h-56 w-full min-w-0 overflow-hidden rounded-3xl bg-surface-2'
            data-testid='profile-desktop-hero-banner'
            aria-hidden='true'
          >
            <DesktopSurfaceImage
              src={verifiedBanner.url}
              alt=''
              sizes='(max-width: 1240px) 100vw, 1200px'
              className='object-cover object-center'
              fallbackVariant='generic'
              fallbackClassName='bg-surface-2'
            />
          </div>
        ) : null}

        <div className='flex min-w-0 items-center gap-6'>
          <div
            className={cn(
              'relative shrink-0 overflow-hidden rounded-full bg-surface-2',
              verifiedBanner ? 'size-24' : 'size-40'
            )}
            data-testid='profile-desktop-cover'
            data-shape='circle'
            aria-hidden='true'
          >
            <DesktopSurfaceImage
              src={heroImageUrl}
              alt=''
              sizes={verifiedBanner ? '96px' : '160px'}
              className='rounded-full object-cover object-center'
              fallbackVariant='avatar'
              fallbackClassName='rounded-full bg-surface-2'
            />
          </div>

          <section
            className='min-w-0 flex-1 space-y-3'
            data-testid='profile-desktop-caption'
          >
            <div className='space-y-1'>
              <div className='flex min-w-0 items-start gap-2'>
                <Link
                  href={profileHref}
                  data-testid='profile-header'
                  className='inline-flex min-w-0 max-w-full rounded-md text-4xl font-semibold leading-tight tracking-tight text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent'
                >
                  <span className='min-w-0 line-clamp-2 wrap-anywhere'>
                    {artist.name}
                  </span>
                </Link>
                {artist.is_verified ? (
                  <VerifiedBadge size='lg' className='mt-2.5 shrink-0' />
                ) : null}
              </div>
              <p className='line-clamp-2 wrap-anywhere text-base text-secondary-token'>
                {latestVisibleRelease?.title ?? heroSubtitle}
              </p>
            </div>

            <div
              className='flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden'
              data-testid='profile-desktop-action-row'
            >
              {primaryActionElement ? (
                <div className='mr-2 shrink-0'>{primaryActionElement}</div>
              ) : null}
              {visibleSocialLinks.map(link => {
                if (!link.platform) return null;
                const href = sanitizePublicHref(link.url);
                if (!href) return null;
                const platformLabel = publicPlatformDisplayName(link.platform);
                const label = publicLinkAriaLabel(
                  artist.name,
                  link.platform,
                  platformLabel
                );
                return (
                  <a
                    key={link.id}
                    href={href}
                    target='_blank'
                    rel='noopener noreferrer'
                    className='inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-secondary-token transition-colors duration-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent'
                    aria-label={label}
                    title={label}
                  >
                    <SocialIcon platform={link.platform} className='h-5 w-5' />
                  </a>
                );
              })}
            </div>
          </section>
        </div>
      </header>

      <div
        className='grid min-h-0 min-w-0 gap-8 [@media(min-width:1180px)]:grid-cols-12'
        data-testid='profile-desktop-columns'
      >
        <div
          className={cn(
            'flex min-h-0 min-w-0 flex-col gap-6',
            hasAside
              ? '[@media(min-width:1180px)]:col-span-7'
              : '[@media(min-width:1180px)]:col-span-12'
          )}
          data-testid='profile-desktop-secondary-grid'
        >
          <DesktopSurfaceCard
            flat
            title='Selected work'
            className='px-0'
            testId='profile-desktop-work'
            actionLabel={
              musicSurface.kind === 'catalog' ? 'View all' : undefined
            }
            onAction={
              musicSurface.kind === 'catalog'
                ? () => onModeSelect('listen')
                : undefined
            }
          >
            {leadRelease ? (
              <div className='-mx-2 space-y-1'>
                <div
                  className='flex min-w-0 items-center gap-4 rounded-2xl p-2'
                  data-testid='profile-desktop-lead-release'
                >
                  <ReleaseArtworkThumb
                    src={leadRelease.artworkUrl}
                    alt={leadRelease.title}
                    size={128}
                  />
                  <div className='min-w-0 flex-1 space-y-3'>
                    <div className='min-w-0'>
                      <p className='line-clamp-2 wrap-anywhere text-xl font-semibold tracking-[-0.03em] text-on-media'>
                        {leadReleaseHref ? (
                          <a
                            href={leadReleaseHref}
                            className='rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
                          >
                            {leadRelease.title}
                          </a>
                        ) : (
                          leadRelease.title
                        )}
                      </p>
                      <p className='truncate text-app text-on-media/45'>
                        {formatReleaseMeta(
                          leadRelease.releaseType,
                          leadRelease.releaseDate
                        )}
                      </p>
                    </div>
                    {leadReleaseHref ? (
                      <Button asChild variant='secondary' size='sm'>
                        <a
                          href={leadReleaseHref}
                          aria-label={`Listen to ${leadRelease.title}`}
                          className='gap-1.5'
                        >
                          <Play className='h-3.5 w-3.5 fill-current' />
                          Listen
                        </a>
                      </Button>
                    ) : null}
                  </div>
                </div>
                {workRows.map(release => (
                  <a
                    key={release.id}
                    href={releaseHref(release.slug)}
                    className='flex min-w-0 items-center gap-4 rounded-2xl p-2 transition-colors duration-subtle hover:bg-on-media/5'
                    data-testid='profile-desktop-work-row'
                  >
                    <ReleaseArtworkThumb
                      src={release.artworkUrl}
                      alt={release.title}
                      size={44}
                    />
                    <div className='min-w-0'>
                      <p className='line-clamp-2 wrap-anywhere text-base font-medium leading-5 tracking-[-0.03em] text-on-media'>
                        {release.title}
                      </p>
                      <p className='truncate text-app text-on-media/45'>
                        {formatReleaseMeta(
                          release.releaseType,
                          release.releaseDate
                        )}
                      </p>
                    </div>
                  </a>
                ))}
              </div>
            ) : (
              <EmptySurfaceBlock>{emptyState.release}</EmptySurfaceBlock>
            )}
          </DesktopSurfaceCard>
        </div>

        {hasAside ? (
          <div
            className='flex min-h-0 min-w-0 flex-col gap-6 [@media(min-width:1180px)]:col-span-5'
            data-testid='profile-desktop-aside'
          >
            {showUpdatesRow || hasTip ? (
              <section
                className='min-w-0'
                data-testid='profile-desktop-support'
                aria-label={`Follow and support ${artist.name}`}
              >
                <div className='-mx-2 grid min-w-0 grid-cols-1 gap-1'>
                  {showUpdatesRow ? (
                    <div
                      className='min-w-0'
                      data-testid='profile-desktop-alerts-card'
                    >
                      <SupportRow
                        title={isSubscribed ? 'Updates on' : 'Get updates'}
                        subtitle={
                          isSubscribed
                            ? 'Manage what you hear about.'
                            : describeUpdateTopics({ hasShows: hasTourDates })
                        }
                        testId={
                          isSubscribed
                            ? 'profile-desktop-manage-updates'
                            : 'profile-desktop-get-updates'
                        }
                        onClick={() => onModeSelect('subscribe')}
                      />
                      {showArtistEmailRow ? (
                        <div className='flex items-center justify-between gap-4 px-3 py-3'>
                          <div className='min-w-0'>
                            <p className='text-sm font-medium text-on-media/85'>
                              Artist Emails
                            </p>
                            <p className='text-xs leading-5 text-on-media/50'>
                              Occasional emails from {artist.name}.
                            </p>
                          </div>
                          <Switch
                            checked={isSubscribed}
                            onCheckedChange={() => onModeSelect('subscribe')}
                            aria-label='Artist Emails'
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {hasTip ? (
                    <div
                      className='min-w-0'
                      data-testid='profile-desktop-payments-card'
                    >
                      <SupportRow
                        title={`Pay ${artist.name}`}
                        subtitle='Send support directly.'
                        testId='profile-desktop-open-payments'
                        onClick={event =>
                          openDrawerFrom(event.currentTarget, 'pay')
                        }
                      />
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {hasEventsDestination ? (
              <DesktopSurfaceCard
                flat
                title='Events'
                className='px-0'
                actionLabel='View Events'
                onAction={() => onModeSelect('tour')}
              >
                <div className='space-y-2'>
                  {upcomingTourDates.slice(0, 1).map(tourDate => (
                    <EventRow key={tourDate.id} tourDate={tourDate} />
                  ))}
                </div>
              </DesktopSurfaceCard>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );

  const catalogListenSidebar = (
    <div
      className={PROFILE_LISTEN_DSP_COLUMN_CLASSNAME}
      data-testid='profile-listen-dsp-column'
    >
      <DesktopSurfaceCard title='Latest Release'>
        <div className='space-y-4'>
          <div className='relative aspect-square overflow-hidden rounded-3xl border border-subtle'>
            <DesktopSurfaceImage
              src={latestVisibleRelease?.artworkUrl}
              alt={latestVisibleRelease?.title ?? artist.name}
              sizes='320px'
              className='object-cover'
              fallbackVariant='release'
            />
          </div>
          <div>
            <p className='text-xl font-semibold tracking-[-0.03em] text-on-media'>
              {latestVisibleRelease?.title ?? 'Latest release'}
            </p>
            <p className='mt-1 text-sm text-on-media/50'>
              {formatReleaseMeta(
                latestVisibleRelease?.releaseType,
                latestVisibleRelease?.releaseDate
              )}
            </p>
          </div>
        </div>
      </DesktopSurfaceCard>
      {musicSurface.kind === 'catalog' && mergedDSPs.length > 0 ? (
        <DesktopSurfaceCard
          title='Listen on'
          testId='profile-listen-desktop-services'
        >
          <StaticListenInterface {...listenServiceProps(artist, mergedDSPs)} />
        </DesktopSurfaceCard>
      ) : null}
      {hasTip ? (
        <SupportRow
          title={`Pay ${artist.name}`}
          subtitle='Send support directly.'
          testId='profile-listen-open-pay'
          onClick={event => openDrawerFrom(event.currentTarget, 'pay')}
        />
      ) : null}
    </div>
  );

  let listenTabContent: React.ReactNode;
  if (musicSurface.kind === 'catalog') {
    listenTabContent = (
      <div
        className={PROFILE_LISTEN_DESKTOP_GRID_CLASSNAME}
        data-testid='profile-listen-desktop-grid'
      >
        <DesktopSurfaceCard
          title='Releases'
          className={PROFILE_LISTEN_RELEASES_COLUMN_CLASSNAME}
          testId='profile-primary-tab-releases'
        >
          <ReleasesView
            releases={musicSurface.visibleReleases}
            artistId={artist.id}
            artistHandle={artist.handle}
            artistName={artist.name}
          />
        </DesktopSurfaceCard>
        {catalogListenSidebar}
      </div>
    );
  } else if (musicSurface.kind === 'artist-streaming') {
    const artistStreamingListen = (
      <DesktopSurfaceCard
        title='Listen'
        className={PROFILE_LISTEN_RELEASES_COLUMN_CLASSNAME}
        testId='profile-primary-tab-artist-streaming'
      >
        <StaticListenInterface {...listenServiceProps(artist, mergedDSPs)} />
      </DesktopSurfaceCard>
    );
    listenTabContent = latestVisibleRelease ? (
      <div
        className={PROFILE_LISTEN_DESKTOP_GRID_CLASSNAME}
        data-testid='profile-listen-desktop-grid'
      >
        {artistStreamingListen}
        {catalogListenSidebar}
      </div>
    ) : (
      artistStreamingListen
    );
  } else {
    listenTabContent = (
      <DesktopSurfaceCard
        title='Releases'
        className='flex-1'
        testId={
          musicSurface.kind === 'error'
            ? 'profile-primary-tab-music-error'
            : 'profile-primary-tab-listen'
        }
      >
        <EmptySurfaceBlock>{emptyState.release}</EmptySurfaceBlock>
      </DesktopSurfaceCard>
    );
  }

  const nonHomeContent =
    activePrimaryTab === 'listen' ? (
      listenTabContent
    ) : activeMode === 'subscribe' && isSubscribed && canGetUpdates ? (
      <DesktopSurfaceCard
        title='Manage updates'
        className='flex-1'
        testId='profile-desktop-manage-settings'
      >
        <AlertsSettingsView
          presentation='embedded'
          isSubscribed={isSubscribed}
          contentPrefs={contentPrefs}
          onTogglePref={onTogglePref}
          onUnsubscribe={onUnsubscribe}
          isUnsubscribing={isUnsubscribing}
        />
      </DesktopSurfaceCard>
    ) : activePrimaryTab === 'tour' ? (
      <DesktopSurfaceCard
        title='Events'
        className='flex-1'
        testId='profile-primary-tab-tour'
      >
        <div className='space-y-2'>
          {upcomingTourDates.length > 0 ? (
            upcomingTourDates.map(tourDate => (
              <EventRow key={tourDate.id} tourDate={tourDate} large />
            ))
          ) : (
            <EmptySurfaceBlock>{emptyState.tour}</EmptySurfaceBlock>
          )}
        </div>
      </DesktopSurfaceCard>
    ) : activePrimaryTab === 'about' ? (
      <DesktopSurfaceCard
        flat
        title='About'
        className='max-w-2xl'
        testId='profile-primary-tab-about'
      >
        <AboutSection
          artist={artist}
          genres={genres}
          pressPhotos={pressPhotos}
          allowPhotoDownloads={allowPhotoDownloads}
          creditSegments={creditSegments}
          contacts={contacts}
        />
      </DesktopSurfaceCard>
    ) : (
      homeOverview
    );

  return (
    <div
      className='profile-desktop-surface relative flex w-full overflow-hidden rounded-3xl bg-(--color-bg-surface-0)'
      data-pen-section='public-profile/profile'
    >
      <div
        ref={setNotificationsPortalContainer}
        className='relative flex min-h-0 w-full flex-col'
        data-interactive-ready={isHydrated ? 'true' : undefined}
        data-mode={activeMode}
        data-testid='profile-desktop-surface'
      >
        <div
          className='relative z-20 shrink-0 px-5 pt-5'
          data-testid='profile-desktop-top-chrome'
        >
          {/* One 1200px container (JOV-17937): the nav, the photo and the
              footer share its left edge; the menu and the work column share
              its right edge. */}
          <div
            className='mx-auto flex w-full max-w-(--profile-desktop-content-max) items-center justify-between gap-4'
            data-testid='profile-desktop-chrome-row'
          >
            <nav
              className='flex min-w-0 items-center gap-1 rounded-full bg-ink-on-media/20 p-1 backdrop-blur-xl'
              aria-label='Profile Navigation'
              data-public-profile-nav={visiblePrimaryTabs
                .map(destination => destination.id)
                .join(',')}
            >
              {visiblePrimaryTabs.map(tab => {
                const Icon = DESKTOP_PROFILE_DESTINATION_ICONS[tab.id];
                const isActive = activePrimaryTab === tab.id;
                const href = getPrimaryTabHref?.(tab.id);
                const Destination = href ? 'a' : PlainButton;
                return (
                  <Destination
                    key={tab.id}
                    {...desktopProfileDestinationActivation(href, () =>
                      onModeSelect(tab.id)
                    )}
                    data-testid={`profile-primary-tab-${tab.id}`}
                    className={cn(
                      'inline-flex h-11 min-w-0 items-center gap-2 rounded-full px-3 text-app font-medium tracking-tight transition-colors duration-subtle active:bg-on-media/8',
                      // Ring on keyboard focus only (:focus-visible), never after a click.
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent [&:focus:not(:focus-visible)]:shadow-none',
                      isActive
                        ? 'text-on-media'
                        : 'text-on-media/50 hover:text-on-media/80'
                    )}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon
                      aria-hidden='true'
                      className={cn(
                        'h-4 w-4 shrink-0 transition-colors duration-subtle',
                        isActive && 'text-on-media'
                      )}
                    />
                    <span>{tab.label}</span>
                  </Destination>
                );
              })}
            </nav>

            <div className='flex shrink-0 items-center gap-2'>
              {/* Back sits beside the menu, so the nav holds its place
                  between modes (the mode-history contract) and still starts
                  on the content edge. */}
              {onBack && showBackChevron ? (
                <IconButton
                  onClick={onBack}
                  size='xl'
                  variant='pearlQuiet'
                  className='profile-top-chrome-icon'
                  ariaLabel='Back'
                >
                  <ChevronLeft className='h-5 w-5' />
                </IconButton>
              ) : null}
              <IconButton
                ref={menuButtonRef}
                variant='pearl'
                size='xl'
                ariaLabel='Menu'
                onClick={() => {
                  if (drawerOpen) {
                    onDrawerOpenChange(false);
                    return;
                  }
                  lastTriggerRef.current = menuButtonRef.current;
                  onOpenMenu();
                }}
                aria-haspopup='dialog'
                aria-expanded={drawerOpen && overlaysEnabled}
              >
                <MoreHorizontal className='h-5 w-5' />
              </IconButton>
            </div>
          </div>
        </div>

        <div className='relative flex min-h-0 flex-1 flex-col overflow-hidden'>
          <div className='pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-bg-base/20' />
          <div
            // The document scrolls at desktop widths (globals.css md+ unlock),
            // so this pane must chain overscroll to the page — `overscroll-contain`
            // trapped the wheel at the pane's edges (JOV-7412).
            className='relative z-10 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-auto [touch-action:pan-y] [will-change:scroll-position] p-5 pt-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
            data-testid='profile-desktop-content-scroll'
          >
            <div
              className='mx-auto flex w-full min-w-0 max-w-(--profile-desktop-content-max) flex-none flex-col gap-4'
              data-testid='profile-desktop-content'
            >
              {nonHomeContent}
              {!hideJovieBranding ? (
                <div
                  className='flex justify-start pb-1 pt-2'
                  data-testid='profile-jovie-branding'
                >
                  <FooterBranding
                    artistHandle={artist.handle}
                    showCTA={false}
                    size='sm'
                    mark='brand'
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {canGetUpdates &&
        visitorAssignmentResolved &&
        activeMode === 'subscribe' &&
        !isSubscribed &&
        overlaysEnabled ? (
          <ProfileInlineNotificationsCTA
            artist={artist}
            presentation='modal'
            portalContainer={notificationsPortalContainer}
            autoOpen
            hideTrigger
            experimentVariant={alertOptInVariant}
            onFlowClosed={onAlertsModalClose}
          />
        ) : null}

        <ProfileUnifiedDrawer
          open={drawerOpen && overlaysEnabled}
          onOpenChange={onDrawerOpenChange}
          view={drawerView}
          onViewChange={onDrawerViewChange}
          artist={artist}
          socialLinks={socialLinks}
          contacts={contacts}
          primaryChannel={primaryChannel}
          dsps={mergedDSPs}
          isSubscribed={isSubscribed}
          contentPrefs={contentPrefs}
          onTogglePref={onTogglePref}
          onUnsubscribe={onUnsubscribe}
          isUnsubscribing={isUnsubscribing}
          shareContext={shareContext}
          hasTip={hasTip}
          hasContacts={hasContacts}
          hasTourDates={hasTourDates}
          genres={genres}
          pressPhotos={pressPhotos}
          allowPhotoDownloads={allowPhotoDownloads}
          creditSegments={creditSegments}
          tourDates={tourDates}
          hasReleases={hasReleases}
          releases={visibleReleases}
          onOpenReleaseCredits={onOpenReleaseCredits}
          presentation={presentation}
          anchorRef={anchorRef}
        />
      </div>
    </div>
  );
}
