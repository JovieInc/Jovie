'use client';

import { useMemo } from 'react';
import { track } from '@/lib/analytics';
import { formatReleaseArtistLine } from '@/lib/discography/formatting';
import { buildSmartLinkPath } from '@/lib/discography/utils';
import {
  formatShelfReleaseType,
  formatSongReleaseYear,
  newestReleaseFirst,
} from '../profile-featured-shelf-copy';
import type { PublicRelease } from '../releases/types';

// Match whole credit names so e.g. "Low" still gets credit on "Slow Weather".
function creditWords(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface ProfileSongRowsProps {
  readonly releases: readonly PublicRelease[];
  readonly artistName: string;
  readonly showLatestBadge?: boolean;
  readonly featuredSlug?: string | null;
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
  artistName,
  featuredSlug,
  showLatestBadge = true,
  artistId,
  artistHandle,
  routeTab = 'music',
  dataTestId = 'profile-song-rows',
}: ProfileSongRowsProps) {
  // Pick Latest before removing the featured release or missing links.
  const sorted = useMemo(
    () => [...releases].sort(newestReleaseFirst),
    [releases]
  );
  const newest = sorted[0];
  const latest =
    newest?.releaseDate && Number.isFinite(Date.parse(newest.releaseDate))
      ? newest
      : null;
  const visibleReleases = sorted.filter(
    release => release.slug && release.slug !== featuredSlug
  );
  const owner = artistName.trim().toLowerCase();
  if (visibleReleases.length === 0) return null;

  return (
    <div className='profile-song-rows' data-testid={dataTestId}>
      {visibleReleases.map(release => {
        const isLatest = showLatestBadge && release === latest;
        const title = ` ${creditWords(release.title)} `;
        const credits = formatReleaseArtistLine(
          release.artistNames.filter(name => {
            const credit = name.trim().toLowerCase();
            const words = creditWords(credit);
            return credit !== owner && !(words && title.includes(` ${words} `));
          })
        );
        const year = formatSongReleaseYear(release.releaseDate);
        return (
          <a
            key={release.id}
            href={buildSmartLinkPath(artistHandle, release.slug)}
            className='profile-song-row profile-release-row focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent'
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
                is_latest: isLatest,
              })
            }
          >
            <div className='min-w-0 flex-1'>
              <p title={release.title} className='profile-song-row-title'>
                {release.title}
              </p>
              <p className='profile-song-row-type'>
                {formatShelfReleaseType(release.releaseType, release.title)}
                {credits ? ` with ${credits}` : null}
              </p>
            </div>
            {isLatest ? (
              <span className='inline-flex h-4 shrink-0 items-center rounded-full bg-btn-primary px-1.5 text-3xs font-semibold tracking-normal text-btn-primary-foreground'>
                Latest
              </span>
            ) : null}
            {year ? <p className='profile-song-row-year'>{year}</p> : null}
          </a>
        );
      })}
    </div>
  );
}
