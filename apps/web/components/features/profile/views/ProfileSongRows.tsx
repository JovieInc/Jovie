'use client';

import { useMemo } from 'react';
import { track } from '@/lib/analytics';
import { buildSmartLinkPath } from '@/lib/discography/utils';
import {
  formatShelfReleaseType,
  formatSongReleaseYear,
  newestReleaseFirst,
} from '../profile-featured-shelf-copy';
import type { PublicRelease } from '../releases/types';

export interface ProfileSongRowsProps {
  readonly releases: readonly PublicRelease[];
  readonly artistId: string;
  readonly artistHandle: string;
  readonly routeTab?: 'music' | 'home';
  readonly dataTestId?: string;
}

/**
 * Word-only song rows for the phone Home shelf and Music tab (JOV-17949).
 * Title 16px, type 13px under it, year at the right, 58px a row. No covers,
 * no rules. Titles wrap; they are never cut off.
 */
export function ProfileSongRows({
  releases,
  artistId,
  artistHandle,
  routeTab = 'music',
  dataTestId = 'profile-song-rows',
}: ProfileSongRowsProps) {
  const visibleReleases = useMemo(
    () =>
      [...releases]
        .filter(release => Boolean(release.slug))
        .sort(newestReleaseFirst),
    [releases]
  );

  if (visibleReleases.length === 0) return null;

  return (
    <div className='profile-song-rows' data-testid={dataTestId}>
      {visibleReleases.map(release => {
        const year = formatSongReleaseYear(release.releaseDate);
        return (
          <a
            key={release.id}
            href={buildSmartLinkPath(artistHandle, release.slug)}
            className='profile-song-row focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent'
            onClick={() =>
              track('release_click', {
                artist_id: artistId,
                profile_id: artistId,
                profile_slug: artistHandle,
                handle: artistHandle,
                current_route_tab: routeTab,
                release_id: release.id,
                release_slug: release.slug,
                release_title: release.title,
                is_latest: false,
              })
            }
          >
            <div className='min-w-0 flex-1'>
              <p className='profile-song-row-title'>{release.title}</p>
              <p className='profile-song-row-type'>
                {formatShelfReleaseType(release.releaseType)}
              </p>
            </div>
            {year ? <p className='profile-song-row-year'>{year}</p> : null}
          </a>
        );
      })}
    </div>
  );
}
