'use client';

import { PublicClaimBanner } from '@/app/[username]/_components/PublicClaimBanner';
import {
  HOMEPAGE_PROFILE_PREVIEW_ARTIST,
  HOMEPAGE_PROFILE_PREVIEW_CONTACTS,
  HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS,
  HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES,
} from '@/components/features/home/homepage-profile-preview-fixture';
import type { ProfileUtilities } from '@/features/profile/contracts';
import { ProfileCompactTemplate } from '@/features/profile/templates/ProfileCompactTemplate';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { Artist } from '@/types/db';
import {
  type DemoProfileCoverCase,
  getDemoProfileAdmissionArtist,
  getDemoProfileAdmissionLatestRelease,
  getDemoProfileAdmissionReleases,
  getDemoProfileAdmissionSocialLinks,
  getDemoProfileAdmissionTourDates,
} from './fixtures/demo-profile-admission-fixture';
import { PublicProfileUtilities } from './PublicProfileUtilities';

const STREAMING_PLATFORMS: ReadonlySet<string> = new Set([
  'spotify',
  'youtube',
  'apple_music',
  'soundcloud',
]);

const NO_STREAMING_FIELDS: Partial<Artist> = {
  spotify_id: '',
  spotify_url: undefined,
  apple_music_url: undefined,
  youtube_url: undefined,
  deezer_id: undefined,
  tidal_id: undefined,
  soundcloud_id: undefined,
};

export interface PublicProfileFixtureProps {
  readonly displayName?: string;
  /** Gives the profile a real wide banner (desktop adaptive hero). */
  readonly banner?: boolean;
  /** Turns fan capture on so the desktop Get-updates/Payments rail mounts. */
  readonly fanCapture?: boolean;
  /** Swaps in release titles far wider than any desktop overview column. */
  readonly longTitles?: boolean;
  readonly longName?: boolean;
  readonly preview?: boolean;
  /** Trims the catalog to one release or none (desktop fill/alignment). */
  readonly releases?: 'one' | 'none';
  /** No releases and no streaming links, so the Music tab is not drawn. */
  readonly noMusic?: boolean;
  /** An invented artist with no photo, for shareable captures. */
  readonly invented?: boolean;
  readonly state?: string;
  readonly tourDates?: readonly TourDateViewModel[];
  readonly utilities?: ProfileUtilities;
  /** Shared demo artist (JOV-17950) for featured-shelf admission cases. */
  readonly demoArtist?: boolean;
  readonly cover?: DemoProfileCoverCase;
  readonly artworkNone?: boolean;
}

/**
 * Deterministic, source-backed public profile used by the canonical
 * `/unfazed` admission route and the guarded E2E fixture.
 *
 * This intentionally uses the real full-public template rather than the
 * embedded preview presentation. It therefore exercises the same responsive
 * desktop/mobile ownership contract without depending on a database row.
 */
export function PublicProfileFixture({
  banner = false,
  displayName,
  fanCapture = false,
  longTitles = false,
  longName = false,
  preview = false,
  releases: releasesProp,
  noMusic = false,
  invented = false,
  state = 'unclaimed',
  tourDates,
  utilities,
  demoArtist = false,
  cover,
  artworkNone = false,
}: Readonly<PublicProfileFixtureProps>) {
  const releases = noMusic ? 'none' : releasesProp;
  const demoReleases = demoArtist
    ? getDemoProfileAdmissionReleases({
        releases,
        longTitles,
        cover,
        artworkNone,
      })
    : null;
  const artist = demoArtist
    ? getDemoProfileAdmissionArtist()
    : {
        ...HOMEPAGE_PROFILE_PREVIEW_ARTIST,
        ...(noMusic ? NO_STREAMING_FIELDS : {}),
        ...(invented ? { image_url: undefined } : {}),
        id: '123e4567-e89b-12d3-a456-426614174000',
        name:
          displayName ??
          (invented
            ? 'Nova Reyes'
            : longName
              ? 'The Extraordinary Midnight Radio Orchestra'
              : 'Unfazed'),
        handle: 'unfazed',
      };
  const socialLinks = demoArtist
    ? getDemoProfileAdmissionSocialLinks()
    : HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS.filter(
        link => !noMusic || !STREAMING_PLATFORMS.has(link.platform)
      );
  const resolvedTourDates = [
    ...(tourDates ??
      (demoArtist
        ? getDemoProfileAdmissionTourDates()
        : HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES)),
  ];
  const resolvedReleases =
    demoReleases ??
    HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES.slice(
      0,
      releases === 'none' ? 0 : releases === 'one' ? 1 : undefined
    ).map(release =>
      longTitles
        ? {
            ...release,
            title: `${release.title} (Extended Midnight Radio Orchestra Remix)`,
          }
        : release
    );

  const profile = (
    <ProfileCompactTemplate
      mode='profile'
      artist={artist}
      socialLinks={socialLinks}
      contacts={[...HOMEPAGE_PROFILE_PREVIEW_CONTACTS]}
      showPayButton
      allowFanCapture={fanCapture}
      latestRelease={
        demoArtist
          ? getDemoProfileAdmissionLatestRelease(resolvedReleases)
          : releases === 'none'
            ? null
            : HOMEPAGE_PROFILE_PREVIEW_RELEASES.live
      }
      profileSettings={{ showOldReleases: true }}
      genres={artist.genres ?? []}
      photoDownloadSizes={[]}
      pressPhotos={[]}
      allowPhotoDownloads={false}
      tourDates={resolvedTourDates}
      releases={resolvedReleases}
      releaseCredits={[
        {
          role: 'producer',
          label: 'Producer',
          entries: [
            {
              artistId: '123e4567-e89b-12d3-a456-426614174001',
              name: 'Tim White',
              handle: 'tim',
              role: 'producer',
              position: 0,
            },
          ],
        },
      ]}
      profileBanner={
        <PublicClaimBanner
          profileHandle={artist.handle}
          displayName={artist.name}
          directClaimSupported
          claimRequiresVerification={state !== 'unclaimed-direct'}
          prefetch={false}
          isClaimed={state === 'claimed' || state === 'owner'}
          visitorState={
            state === 'owner'
              ? 'owner'
              : state === 'claimed'
                ? 'claimed_public'
                : 'organic_unclaimed'
          }
        />
      }
      profileHeroBanner={
        banner
          ? {
              url: '/images/mock-profile/banner-wide.webp',
              width: 2400,
              height: 800,
            }
          : null
      }
      embeddedPreview={preview}
    />
  );
  return (
    <PublicProfileUtilities
      handle={artist.handle}
      artistName={artist.name}
      utilities={preview ? undefined : utilities}
    >
      {profile}
    </PublicProfileUtilities>
  );
}
