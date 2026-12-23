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
import { PublicProfileUtilities } from './PublicProfileUtilities';

export interface PublicProfileFixtureProps {
  /** Catalog size: the full fixture, a single release, or none (JOV-17936). */
  readonly catalog?: 'full' | 'one' | 'none';
  readonly displayName?: string;
  /** Turns fan capture on so the desktop Get-updates/Payments rail mounts. */
  readonly fanCapture?: boolean;
  /** Swaps in release titles far wider than any desktop overview column. */
  readonly longTitles?: boolean;
  readonly longName?: boolean;
  readonly preview?: boolean;
  readonly state?: string;
  readonly tourDates?: readonly TourDateViewModel[];
  readonly utilities?: ProfileUtilities;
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
  catalog = 'full',
  displayName,
  fanCapture = false,
  longTitles = false,
  longName = false,
  preview = false,
  state = 'unclaimed',
  tourDates = HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES,
  utilities,
}: Readonly<PublicProfileFixtureProps>) {
  const artist = {
    ...HOMEPAGE_PROFILE_PREVIEW_ARTIST,
    id: '123e4567-e89b-12d3-a456-426614174000',
    name:
      displayName ??
      (longName ? 'The Extraordinary Midnight Radio Orchestra' : 'Unfazed'),
    handle: 'unfazed',
  };
  const catalogReleases = HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES.slice(
    0,
    catalog === 'none' ? 0 : catalog === 'one' ? 1 : undefined
  );

  const profile = (
    <ProfileCompactTemplate
      mode='profile'
      artist={artist}
      socialLinks={[...HOMEPAGE_PROFILE_PREVIEW_SOCIAL_LINKS]}
      contacts={[...HOMEPAGE_PROFILE_PREVIEW_CONTACTS]}
      showPayButton
      allowFanCapture={fanCapture}
      latestRelease={
        catalog === 'none' ? null : HOMEPAGE_PROFILE_PREVIEW_RELEASES.live
      }
      profileSettings={{ showOldReleases: true }}
      genres={artist.genres ?? []}
      photoDownloadSizes={[]}
      pressPhotos={[]}
      allowPhotoDownloads={false}
      tourDates={[...tourDates]}
      releases={catalogReleases.map(release =>
        longTitles
          ? {
              ...release,
              title: `${release.title} (Extended Midnight Radio Orchestra Remix)`,
            }
          : release
      )}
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
