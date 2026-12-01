'use client';

// @coverage-via apps/web/tests/components/profile/ProfileDrawerShell.interaction.test.tsx

import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArtistNotificationsCTA } from '@/features/profile/artist-notifications-cta/ArtistNotificationsCTA';
import { TwoStepNotificationsCTA } from '@/features/profile/artist-notifications-cta/TwoStepNotificationsCTA';
import type { ProfileSurfacePresentation } from '@/features/profile/contracts';
import { TourDrawerContent } from '@/features/profile/TourModePanel';
import {
  extractVenmoUsername,
  isAllowedVenmoUrl,
} from '@/features/profile/utils/venmo';
import { PublicShareActionList } from '@/features/share/PublicShareMenu';
import { track } from '@/lib/analytics';
import { EASE_EMPHASIZED } from '@/lib/animation/motion-primitives';
import type { AvailableDSP } from '@/lib/dsp';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';
import type { EntityMentionSegment } from '@/lib/profile/entity-mentions';
import type { ShareContext } from '@/lib/share/types';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { PublicContact, PublicContactChannel } from '@/types/contacts';
import type { Artist, LegacySocialLink } from '@/types/db';
import type { NotificationContentType } from '@/types/notifications';
import type { PressPhoto } from '@/types/press-photos';
import { AboutSection } from './AboutSection';
import { AlertsSettingsView } from './AlertsSettingsView';
import { ProfileContactDrawerContent } from './ProfileContactDrawerContent';
import { ProfileDrawerShell } from './ProfileDrawerShell';
import type { PublicRelease } from './releases/types';
import { StaticListenInterface } from './StaticListenInterface';
import { MenuView } from './views/MenuView';
import { PayView } from './views/PayView';
import { ReleasesView } from './views/ReleasesView';
import { PROFILE_VIEW_REGISTRY } from './views/registry';

export type DrawerView =
  | 'menu'
  | 'share'
  | 'notifications'
  | 'about'
  | 'listen'
  | 'subscribe'
  | 'contact'
  | 'pay'
  | 'tour'
  | 'releases';

interface ProfileUnifiedDrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly view: DrawerView;
  readonly onViewChange: (view: DrawerView) => void;
  readonly artist: Artist;
  readonly socialLinks: LegacySocialLink[];
  readonly contacts: PublicContact[];
  readonly primaryChannel: (contact: PublicContact) => PublicContactChannel;
  readonly dsps: AvailableDSP[];
  readonly isSubscribed: boolean;
  readonly contentPrefs: Record<NotificationContentType, boolean>;
  readonly onTogglePref: (key: NotificationContentType) => void;
  readonly onUnsubscribe: () => void;
  readonly isUnsubscribing: boolean;
  readonly shareContext: ShareContext;
  readonly enableDynamicEngagement?: boolean;
  readonly subscribeTwoStep?: boolean;
  readonly hasTip: boolean;
  readonly stripeTipsAvailable?: boolean;
  readonly hasContacts: boolean;
  readonly genres?: string[] | null;
  readonly pressPhotos?: readonly PressPhoto[];
  readonly allowPhotoDownloads?: boolean;
  /** Selected-credits segments for the About destination (JOV-6199). */
  readonly creditSegments?: readonly EntityMentionSegment[];
  readonly tourDates?: TourDateViewModel[];
  readonly hasTourDates: boolean;
  readonly hasReleases: boolean;
  readonly releases?: readonly PublicRelease[];
  readonly presentation?: ProfileSurfacePresentation;
  /** Desktop: anchor a compact popover to this element instead of a sheet. */
  readonly anchorRef?: React.RefObject<HTMLElement | null>;
  readonly onOpenReleaseCredits?: () => void;
}

const PAY_AMOUNTS = [5, 10, 20];

function resolveRegistryKey(
  view: DrawerView
): keyof typeof PROFILE_VIEW_REGISTRY {
  return view === 'releases' || view === 'tour' ? 'menu' : view;
}

function resolveViewMeta({
  view,
  canOpenReleasesDrawer,
  canOpenTourDrawer,
  registryKey,
}: {
  readonly view: DrawerView;
  readonly canOpenReleasesDrawer: boolean;
  readonly canOpenTourDrawer: boolean;
  readonly registryKey: keyof typeof PROFILE_VIEW_REGISTRY;
}) {
  if (view === 'releases' && canOpenReleasesDrawer) {
    return { title: 'Releases', subtitle: undefined };
  }

  if (view === 'tour' && canOpenTourDrawer) {
    return { title: 'Events', subtitle: undefined };
  }

  return PROFILE_VIEW_REGISTRY[registryKey];
}

function resolveRenderedView({
  view,
  canOpenReleasesDrawer,
  canOpenTourDrawer,
}: {
  readonly view: DrawerView;
  readonly canOpenReleasesDrawer: boolean;
  readonly canOpenTourDrawer: boolean;
}): DrawerView {
  if (view === 'releases' && !canOpenReleasesDrawer) {
    return 'menu';
  }

  if (view === 'tour' && !canOpenTourDrawer) {
    return 'menu';
  }

  return view;
}

export function ProfileUnifiedDrawer({
  open,
  onOpenChange,
  view,
  onViewChange,
  artist,
  socialLinks,
  contacts,
  primaryChannel,
  dsps,
  isSubscribed,
  contentPrefs,
  onTogglePref,
  onUnsubscribe,
  isUnsubscribing,
  shareContext,
  enableDynamicEngagement = false,
  subscribeTwoStep = false,
  hasTip,
  stripeTipsAvailable = false,
  hasContacts,
  genres,
  pressPhotos = [],
  allowPhotoDownloads = false,
  creditSegments,
  tourDates = [],
  hasTourDates,
  hasReleases,
  releases = [],
  onOpenReleaseCredits,
  presentation = 'standalone',
  anchorRef,
}: ProfileUnifiedDrawerProps) {
  const visibleReleases = useMemo(
    () => releases.filter(r => Boolean(r.slug)),
    [releases]
  );
  const canOpenReleasesDrawer = hasReleases && visibleReleases.length > 0;
  const canOpenTourDrawer = hasTourDates && tourDates.length > 0;

  const registryKey = resolveRegistryKey(view);
  const meta = resolveViewMeta({
    view,
    canOpenReleasesDrawer,
    canOpenTourDrawer,
    registryKey,
  });
  const renderedView = resolveRenderedView({
    view,
    canOpenReleasesDrawer,
    canOpenTourDrawer,
  });

  const handleOpenChange = useCallback(
    (next: boolean) => {
      onOpenChange(next);
    },
    [onOpenChange]
  );

  const navigateTo = useCallback(
    (next: DrawerView) => {
      onViewChange(next);
    },
    [onViewChange]
  );

  // Track mode views
  useEffect(() => {
    if (!open) return;
    switch (view) {
      case 'listen':
        track('listen_drawer_open', { handle: artist.handle });
        break;
      case 'contact':
        track('contacts_drawer_open', {
          handle: artist.handle,
          contacts_count: contacts.length,
        });
        break;
      case 'pay':
        track('tip_drawer_open', { handle: artist.handle });
        // @ts-expect-error joviePixel is injected by JoviePixel
        globalThis.joviePixel?.track?.('tip_page_view');
        break;
      case 'releases':
        track('releases_drawer_open', {
          handle: artist.handle,
          releases_count: visibleReleases.length,
        });
        break;
      case 'tour':
        if (canOpenTourDrawer) {
          track('tour_drawer_open', {
            handle: artist.handle,
            tour_dates_count: tourDates.length,
          });
        }
        break;
      default:
        break;
    }
  }, [
    open,
    view,
    artist.handle,
    canOpenTourDrawer,
    contacts.length,
    tourDates.length,
    visibleReleases.length,
  ]);

  // Intentionally do NOT mutate `view` when capability flips false: rendering
  // already falls back to 'menu' via `resolveRenderedView`/`resolveViewMeta`,
  // and snapping parent state back would blink the drawer whenever the
  // releases query transiently returns empty data. See JOV-2150.

  const venmoLink =
    socialLinks.find(link => link.platform === 'venmo')?.url ?? null;
  const hasValidVenmoLink = venmoLink !== null && isAllowedVenmoUrl(venmoLink);
  const venmoUsername = extractVenmoUsername(venmoLink);

  const isSubView = renderedView !== 'menu';
  // The view the drawer opened on. Share opened directly (from the profile's
  // share action, not from the menu) has nowhere to go back to: it gets the
  // direct header (title + close) and floats above the safe area.
  // Stored-from-previous-render pattern: updates only when `open` flips, so
  // it cannot loop, and needs no effect (no flash of the wrong header).
  const [entry, setEntry] = useState<{
    readonly open: boolean;
    readonly view: DrawerView | null;
  }>(() => ({ open, view: open ? view : null }));
  if (entry.open !== open) {
    setEntry({ open, view: open ? view : null });
  }
  const entryView = entry.open === open ? entry.view : open ? view : null;
  const isDirectShare = renderedView === 'share' && entryView === 'share';
  const navigationLevel = isDirectShare
    ? 'direct'
    : isSubView
      ? 'secondary'
      : 'root';

  const prefersReducedMotion = useReducedMotion();

  return (
    <ProfileDrawerShell
      open={open}
      onOpenChange={handleOpenChange}
      title={renderedView === 'pay' ? `Pay ${artist.name}` : meta.title}
      subtitle={'subtitle' in meta ? meta.subtitle : undefined}
      onBack={
        navigationLevel === 'secondary' ? () => navigateTo('menu') : undefined
      }
      navigationLevel={navigationLevel}
      floating={isDirectShare}
      dataTestId='profile-menu-drawer'
      presentation={presentation}
      anchorRef={anchorRef}
      centerTitle={renderedView === 'pay'}
    >
      <AnimatePresence mode='wait' initial={false}>
        <motion.div
          key={renderedView}
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.1, ease: EASE_EMPHASIZED }
          }
        >
          {renderedView === 'menu' && (
            <MenuView
              onNavigate={next => navigateTo(next as DrawerView)}
              hasReleases={canOpenReleasesDrawer}
              hasTourDates={canOpenTourDrawer}
              hasTip={hasTip}
              hasContacts={hasContacts}
              onOpenReleaseCredits={
                onOpenReleaseCredits
                  ? () => {
                      handleOpenChange(false);
                      onOpenReleaseCredits();
                    }
                  : undefined
              }
            />
          )}

          {renderedView === 'share' && (
            <PublicShareActionList
              context={shareContext}
              drawerHeader={isDirectShare ? 'direct' : 'secondary'}
              onActionComplete={() => handleOpenChange(false)}
            />
          )}

          {renderedView === 'notifications' && (
            <AlertsSettingsView
              isSubscribed={isSubscribed}
              contentPrefs={contentPrefs}
              onTogglePref={onTogglePref}
              onUnsubscribe={onUnsubscribe}
              isUnsubscribing={isUnsubscribing}
              presentation='embedded'
              unsubscribeLabel='Turn off notifications'
              unsubscribingLabel={'Turning off\u2026'}
            />
          )}

          {renderedView === 'listen' && (
            <div
              className='flex justify-center'
              data-testid='profile-mode-drawer-listen'
            >
              <StaticListenInterface
                artist={artist}
                handle={artist.handle}
                dspsOverride={dsps}
                enableDynamicEngagement={enableDynamicEngagement}
              />
            </div>
          )}

          {renderedView === 'subscribe' && (
            <div data-testid='profile-mode-drawer-subscribe'>
              {subscribeTwoStep ? (
                <TwoStepNotificationsCTA
                  artist={artist}
                  startExpanded
                  presentation='overlay'
                />
              ) : (
                <ArtistNotificationsCTA
                  artist={artist}
                  presentation='overlay'
                  variant='button'
                  autoOpen
                  forceExpanded
                  hideListenFallback
                />
              )}
            </div>
          )}

          {renderedView === 'contact' && (
            <ProfileContactDrawerContent
              artistHandle={artist.handle}
              contacts={contacts}
              primaryChannel={primaryChannel}
              dataTestId='profile-mode-drawer-contact'
            />
          )}

          {renderedView === 'about' && (
            <div data-testid='profile-mode-drawer-about'>
              <AboutSection
                artist={artist}
                genres={genres}
                pressPhotos={pressPhotos}
                allowPhotoDownloads={allowPhotoDownloads}
                creditSegments={creditSegments}
                contacts={contacts}
              />
            </div>
          )}

          {renderedView === 'tour' && (
            <div data-testid='profile-mode-drawer-tour'>
              <TourDrawerContent artist={artist} tourDates={tourDates} />
            </div>
          )}

          {renderedView === 'releases' && canOpenReleasesDrawer && (
            <div className='-mx-5'>
              <ReleasesView
                releases={visibleReleases}
                artistId={artist.id}
                artistHandle={artist.handle}
                artistName={artist.name}
              />
            </div>
          )}

          {renderedView === 'pay' && (
            <div data-testid='profile-mode-drawer-pay'>
              {hasValidVenmoLink || stripeTipsAvailable ? (
                <PayView
                  profileId={artist.id}
                  artistHandle={artist.handle}
                  venmoLink={hasValidVenmoLink ? (venmoLink ?? '') : ''}
                  venmoUsername={hasValidVenmoLink ? venmoUsername : null}
                  amounts={PAY_AMOUNTS}
                  surface='flat'
                  initialStripeAvailable={
                    stripeTipsAvailable ? true : undefined
                  }
                />
              ) : (
                <div className='px-4 py-5 text-center'>
                  <p className='text-sm font-semibold text-primary-token'>
                    Payments not available yet
                  </p>
                  <p className='mt-2 text-sm leading-6 text-tertiary-token'>
                    This profile has not enabled payments yet.
                  </p>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </ProfileDrawerShell>
  );
}
