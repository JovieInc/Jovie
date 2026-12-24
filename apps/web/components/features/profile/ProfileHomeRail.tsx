'use client';

import { memo, type ReactNode, useMemo } from 'react';
import type { ProfileRenderMode } from '@/features/profile/contracts';
import type { ProfilePrimaryActionCardRelease } from '@/features/profile/ProfilePrimaryActionCard';
import {
  startOfProfileSurfaceLocalDay as startOfLocalDay,
  toProfileSurfaceDateValue as toDateValue,
} from '@/features/profile/profile-surface-state';
import { useReleaseAwareNow } from '@/hooks/useReleaseAwareNow';
import { useTourDateProximity } from '@/hooks/useTourDateProximity';
import type { UserLocation } from '@/hooks/useUserLocation';
import { useUserLocation } from '@/hooks/useUserLocation';
import {
  DEFAULT_PROFILE_PAC_ASSIGNMENT,
  type ProfilePacAssignment,
} from '@/lib/flags/profile-pac';
import type { PublicMerchCard } from '@/lib/merch/types';
import type { ProfileCardAccentAssignment } from '@/lib/profile/mode-card-accent';
import { getProfileReleaseVisibility } from '@/lib/profile/release-visibility';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { Artist } from '@/types/db';
import {
  isPacReleaseUpcoming,
  ProfilePacCard,
  type ProfilePacRelease,
} from './pac/ProfilePacCard';
import type { PublicRelease } from './releases/types';
import { usePacEvents } from './usePacEvents';
import { ReleasesView } from './views/ReleasesView';

interface ProfileHomeRailProps {
  readonly artist: Artist;
  readonly latestRelease?: ProfilePrimaryActionCardRelease | null;
  readonly profileSettings?: {
    readonly showOldReleases?: boolean;
  } | null;
  readonly tourDates?: readonly TourDateViewModel[];
  readonly hasPlayableDestinations: boolean;
  readonly captureEnabled?: boolean;
  readonly renderMode?: ProfileRenderMode;
  readonly previewActionLabel?: string;
  readonly isSubscribed?: boolean;
  readonly profilePacAssignment?: ProfilePacAssignment;
  readonly viewerLocation?: UserLocation | null;
  readonly resolveNearbyTour?: boolean;
  readonly merchCards?: readonly PublicMerchCard[];
  readonly releases?: readonly PublicRelease[];
  readonly hasTip?: boolean;
  /**
   * Set when the profile has no hero photo: the PAC card's artwork becomes
   * the LCP image, so it must load with priority instead of lazy.
   */
  readonly pacArtPriority?: boolean;
  /** Rotating accent for the featured Listen card (mode-card-accent.ts). */
  readonly featuredAccent?: ProfileCardAccentAssignment;
  /**
   * Replaces More Releases with the next tab's content under the featured
   * card, given the featured release so it is not listed twice (JOV-17936).
   */
  readonly renderTrailing?: (featuredSlug: string | null) => ReactNode;
}

function getUpcomingTourDates(
  tourDates: readonly TourDateViewModel[],
  now = new Date()
) {
  const today = startOfLocalDay(now);

  return [...tourDates]
    .filter(tourDate => {
      const start = toDateValue(tourDate.startDate);
      return (
        start !== null && startOfLocalDay(start).getTime() >= today.getTime()
      );
    })
    .sort(
      (left, right) =>
        (toDateValue(left.startDate)?.getTime() ?? 0) -
        (toDateValue(right.startDate)?.getTime() ?? 0)
    );
}

/** Releases listed under the featured card on Home (JOV-17936). */
export const HOME_MORE_RELEASES_LIMIT = 3;

function getReleaseTime(release: PublicRelease): number {
  const parsed = release.releaseDate ? Date.parse(release.releaseDate) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Editorial surface (JOV-6199, JOV-7123): Home leads with one curated card,
 * the featured PAC. The PAC's state machine resolves the subject per visitor
 * (release, merch, next show, tip, listen, capture). When the artist has more
 * than one release, the next few follow right under the card as rows, so the
 * card never floats over an empty band (JOV-17936). The full catalog lives
 * on the Music destination and fan capture lives inside the card's prompt
 * state.
 */
export const ProfileHomeRail = memo(function ProfileHomeRail({
  artist,
  latestRelease,
  profileSettings,
  tourDates = [],
  hasPlayableDestinations,
  captureEnabled = true,
  renderMode = 'interactive',
  isSubscribed = false,
  profilePacAssignment = DEFAULT_PROFILE_PAC_ASSIGNMENT,
  viewerLocation,
  resolveNearbyTour = true,
  merchCards = [],
  releases = [],
  hasTip = false,
  pacArtPriority = false,
  featuredAccent,
  renderTrailing,
}: Readonly<ProfileHomeRailProps>) {
  // PAC instrumentation (spec §8): pac_exposure fires when the card is ≥50%
  // visible, once per state per session, keyed to the visitor's variant.
  const { exposureRef } = usePacEvents({
    profileId: artist.id,
    assignment: profilePacAssignment,
    enabled: renderMode !== 'preview',
  });
  // Re-evaluate visibility at the release boundary so the card's "Launches in"
  // chrome transitions to "Out Now" when the release drops, even if the
  // page was served from a stale ISR cache.
  const now = useReleaseAwareNow(latestRelease?.releaseDate);
  const upcomingTourDates = useMemo(
    () => getUpcomingTourDates(tourDates, now),
    [now, tourDates]
  );
  const releaseVisibility = useMemo(
    () => getProfileReleaseVisibility(latestRelease, profileSettings, now),
    [latestRelease, now, profileSettings]
  );
  const shouldResolveGeo =
    resolveNearbyTour &&
    viewerLocation === undefined &&
    upcomingTourDates.length > 0 &&
    !releaseVisibility?.show;
  // one-modal-layer-v1: never open the browser geolocation prompt from a
  // passive surface — use cached/granted location only.
  const { location } = useUserLocation({
    enabled: shouldResolveGeo,
    permissionMode: 'granted-only',
  });
  const effectiveLocation = viewerLocation ?? location;
  const { nearbyDates } = useTourDateProximity(
    upcomingTourDates,
    effectiveLocation
  );
  const nearbyTourDateId = nearbyDates[0]?.date?.id ?? null;

  // Primary Action Card subject: the visible latest release (preferred) or
  // the newest catalog release. Preview URL comes from the lite releases
  // payload; when absent the PAC degrades to a link-out (no inline play).
  const pacRelease = useMemo<ProfilePacRelease | null>(() => {
    if (releaseVisibility?.show && latestRelease) {
      const catalogMatch = releases.find(
        release => release.slug === latestRelease.slug
      );
      return {
        title: latestRelease.title,
        slug: latestRelease.slug,
        artworkUrl: latestRelease.artworkUrl,
        previewUrl: catalogMatch?.previewUrl ?? null,
        releaseType: latestRelease.releaseType,
        releaseDate: latestRelease.releaseDate,
      };
    }
    // Fallback subject: the newest release fans can already play. An
    // upcoming release is only featured through the visibility rules above
    // (countdown), never as an implicit "latest" — that disagreed with the
    // profile's own "latest release" copy and linked "Listen" to a
    // coming-soon page.
    const linkable = releases.filter(release => release.slug !== '');
    const newest =
      linkable.find(release => !isPacReleaseUpcoming(release, now)) ??
      linkable[0];
    if (!newest) return null;
    return {
      title: newest.title,
      slug: newest.slug,
      artworkUrl: newest.artworkUrl,
      previewUrl: newest.previewUrl ?? null,
      releaseType: newest.releaseType,
      releaseDate: newest.releaseDate,
    };
  }, [latestRelease, now, releases, releaseVisibility?.show]);

  const pacNextShow =
    upcomingTourDates.find(show => show.id === nearbyTourDateId) ??
    upcomingTourDates[0] ??
    null;
  // Streaming destinations alone are not a featured subject: with no real
  // release the card would show the artist name as a release title, fallback
  // artwork and a "Listen now" that leads nowhere. The header and Music tab
  // already carry the listen destinations. Shared by the onboarding preview.
  const hasPacSubject = Boolean(
    pacRelease || merchCards[0] || pacNextShow || hasTip
  );
  const featuredSlug = hasPacSubject ? (pacRelease?.slug ?? null) : null;
  const moreReleases = useMemo(
    () =>
      releases
        .filter(release => release.slug !== '' && release.slug !== featuredSlug)
        .sort((left, right) => getReleaseTime(right) - getReleaseTime(left))
        .slice(0, HOME_MORE_RELEASES_LIMIT),
    [featuredSlug, releases]
  );
  const showMoreReleases =
    !renderTrailing && renderMode !== 'preview' && moreReleases.length > 0;

  // Pen parity (Tim, 2026-09-26/28): the featured editorial card is the one
  // card surface under the tabs. It replaced the highlights carousel; the
  // releases after it are rows, not a second card stack.
  return (
    <div
      ref={exposureRef}
      className='flex min-w-0 shrink-0 flex-col gap-6 md:mx-auto md:w-full md:max-w-(--profile-featured-max-width)'
      data-testid='profile-home-rail'
    >
      <h2 className='sr-only'>Profile Highlights From {artist.name}</h2>
      {hasPacSubject ? (
        <ProfilePacCard
          artist={artist}
          release={pacRelease}
          merchCard={merchCards[0] ?? null}
          nextShow={pacNextShow}
          hasTip={hasTip}
          assignment={profilePacAssignment}
          isSubscribed={isSubscribed}
          renderMode={renderMode}
          layout='profile-landscape'
          presentation='featured'
          accent={featuredAccent}
          artPriority={pacArtPriority}
          hasPlayableDestinations={hasPlayableDestinations}
          captureEnabled={captureEnabled}
        />
      ) : null}
      {showMoreReleases ? (
        <section
          aria-labelledby='profile-home-more-releases-heading'
          className='min-w-0'
          data-testid='profile-home-more-releases'
        >
          <h3
            id='profile-home-more-releases-heading'
            className='text-balance px-4 pb-2 text-app font-medium leading-5 text-on-media/65'
          >
            More Releases
          </h3>
          <ReleasesView
            releases={moreReleases}
            artistId={artist.id}
            artistHandle={artist.handle}
            artistName={artist.name}
            routeTab='home'
            showLatestBadge={false}
            dataTestId='profile-home-more-releases-list'
          />
        </section>
      ) : null}
      {renderTrailing?.(featuredSlug)}
    </div>
  );
});
