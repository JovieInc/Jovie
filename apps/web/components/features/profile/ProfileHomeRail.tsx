'use client';

import { memo, type ReactNode, useMemo } from 'react';
import type { ProfileRenderMode } from '@/features/profile/contracts';
import type { ProfilePrimaryActionCardRelease } from '@/features/profile/ProfilePrimaryActionCard';
import { useReleaseAwareNow } from '@/hooks/useReleaseAwareNow';
import type { PublicMerchCard } from '@/lib/merch/types';
import { getProfileReleaseVisibility } from '@/lib/profile/release-visibility';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { Artist } from '@/types/db';
import { BookingPressRow } from './BookingPressRow';
import { ProfileFeaturedShelf } from './ProfileFeaturedShelf';
import { isShelfReleaseUpcoming } from './profile-featured-shelf-copy';
import type { PublicRelease } from './releases/types';
import { ProfileSongRows } from './views/ProfileSongRows';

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
  readonly profilePacAssignment?: unknown;
  readonly viewerLocation?: unknown;
  readonly resolveNearbyTour?: boolean;
  readonly merchCards?: readonly PublicMerchCard[];
  readonly releases?: readonly PublicRelease[];
  readonly hasTip?: boolean;
  /**
   * Set when the profile has no hero photo: the shelf cover becomes the
   * LCP image, so it must load with priority instead of lazy.
   */
  readonly pacArtPriority?: boolean;
  readonly featuredAccent?: unknown;
  /**
   * Replaces remaining songs with the next tab's content under the shelf,
   * given the featured release so it is not listed twice (JOV-17936).
   */
  readonly renderTrailing?: (featuredSlug: string | null) => ReactNode;
}

function getReleaseTime(release: PublicRelease): number {
  const parsed = release.releaseDate ? Date.parse(release.releaseDate) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Phone Home (JOV-17949): the featured shelf replaces the large card.
 * A visible release leads; streaming destinations, merch, shows and tips
 * are not a shelf subject. Remaining songs follow as word rows when the
 * Music pane is not already trailing.
 */
export const ProfileHomeRail = memo(function ProfileHomeRail({
  artist,
  latestRelease,
  profileSettings,
  renderMode = 'interactive',
  releases = [],
  pacArtPriority = false,
  renderTrailing,
}: Readonly<ProfileHomeRailProps>) {
  const now = useReleaseAwareNow(latestRelease?.releaseDate);
  const releaseVisibility = useMemo(
    () =>
      getProfileReleaseVisibility(latestRelease, profileSettings, now, {
        requireArtwork: false,
      }),
    [latestRelease, now, profileSettings]
  );

  const shelfRelease = useMemo(() => {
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
    const linkable = releases.filter(release => release.slug !== '');
    const newest =
      linkable.find(
        release => !isShelfReleaseUpcoming(release.releaseDate, now)
      ) ?? linkable[0];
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

  const featuredSlug = shelfRelease?.slug ?? null;
  const moreReleases = useMemo(
    () =>
      releases
        .filter(release => release.slug !== '' && release.slug !== featuredSlug)
        .sort((left, right) => getReleaseTime(right) - getReleaseTime(left)),
    [featuredSlug, releases]
  );
  const showMoreReleases =
    !renderTrailing && renderMode !== 'preview' && moreReleases.length > 0;

  return (
    <div
      className='flex min-w-0 shrink-0 flex-col gap-6 md:mx-auto md:w-full md:max-w-(--profile-featured-max-width)'
      data-testid='profile-home-rail'
    >
      <h2 className='sr-only'>Profile Highlights From {artist.name}</h2>
      {shelfRelease ? (
        <ProfileFeaturedShelf
          key={shelfRelease.artworkUrl}
          artistHandle={artist.handle}
          release={shelfRelease}
          renderMode={renderMode}
          artPriority={pacArtPriority}
        />
      ) : null}
      {renderMode !== 'preview' && (
        <BookingPressRow artist={artist} afterShelf={!!shelfRelease} />
      )}
      {showMoreReleases ? (
        <section
          aria-labelledby='profile-home-more-releases-heading'
          className='min-w-0'
          data-testid='profile-home-more-releases'
        >
          <h3 id='profile-home-more-releases-heading' className='sr-only'>
            More Releases
          </h3>
          <ProfileSongRows
            releases={moreReleases}
            artistId={artist.id}
            artistHandle={artist.handle}
            routeTab='home'
            dataTestId='profile-home-more-releases-list'
          />
        </section>
      ) : null}
      {renderTrailing?.(featuredSlug)}
    </div>
  );
});
