'use client';

import { useMemo, ViewTransition } from 'react';
import {
  ARTWORK_FIT_CLASSNAME,
  ArtworkFrame,
} from '@/components/atoms/ArtworkFrame';
import { ImageWithFallback } from '@/components/atoms/ImageWithFallback';
import { track } from '@/lib/analytics';
import { formatReleaseArtistLine } from '@/lib/discography/formatting';
import { releaseCoverTransitionName } from '@/lib/motion/view-transition-names';
import type { PublicRelease } from '../releases/types';

const YEAR_HEADER_THRESHOLD = 15;

function formatReleaseType(type: string): string {
  switch (type) {
    case 'single':
      return 'Single';
    case 'ep':
      return 'EP';
    case 'album':
      return 'Album';
    case 'compilation':
      return 'Compilation';
    case 'live':
      return 'Live';
    case 'mixtape':
      return 'Mixtape';
    case 'music_video':
      return 'Video';
    default:
      return 'Release';
  }
}

function getReleaseTime(release: PublicRelease): number | null {
  const time = release.releaseDate ? Date.parse(release.releaseDate) : NaN;
  return Number.isFinite(time) ? time : null;
}

export interface ReleasesViewProps {
  readonly releases: readonly PublicRelease[];
  readonly artistId: string;
  readonly artistHandle: string;
  readonly artistName: string;
}

export function ReleasesView({
  releases,
  artistId,
  artistHandle,
  artistName,
}: ReleasesViewProps) {
  const ownerNameLower = artistName.toLowerCase();
  const visibleReleases = useMemo(
    () =>
      releases
        .flatMap(release => {
          if (!release.slug) return [];

          const time = getReleaseTime(release);
          return [
            {
              release,
              slug: release.slug,
              time,
              year: time === null ? null : new Date(time).getUTCFullYear(),
            },
          ];
        })
        .sort(
          (left, right) => (right.time ?? -Infinity) - (left.time ?? -Infinity)
        ),
    [releases]
  );

  const showYears =
    visibleReleases.length >= YEAR_HEADER_THRESHOLD &&
    new Set(
      visibleReleases.flatMap(({ year }) => (year === null ? [] : [year]))
    ).size >= 2;

  const getReleaseMeta = (release: PublicRelease, year: number | null) => {
    const collaborators = release.artistNames.filter(
      name => name.toLowerCase() !== ownerNameLower
    );
    return [
      collaborators.length > 0 ? formatReleaseArtistLine(collaborators) : null,
      formatReleaseType(release.releaseType),
      year,
    ]
      .filter(part => part !== null)
      .join(' • ');
  };

  if (visibleReleases.length === 0) {
    return (
      <p className='px-4 py-5 text-sm text-secondary-token'>No releases yet.</p>
    );
  }

  return (
    <ol
      className='list-decimal divide-y divide-subtle border-y border-subtle marker:content-none'
      data-testid='profile-mode-drawer-releases'
    >
      {visibleReleases.map(({ release, slug, year }, index) => {
        const showHeader =
          showYears &&
          year !== null &&
          year !== visibleReleases[index - 1]?.year;
        const meta = getReleaseMeta(release, year);

        return (
          <li key={release.id}>
            {showHeader ? (
              <div
                aria-hidden='true'
                className='px-4 pb-2 pt-5 font-caption text-xs font-medium text-secondary-token'
                data-testid='release-year-header'
              >
                {year}
              </div>
            ) : null}

            <a
              href={`/${artistHandle}/${slug}`}
              onClick={() =>
                track('release_click', {
                  artist_id: artistId,
                  profile_id: artistId,
                  profile_slug: artistHandle,
                  handle: artistHandle,
                  current_route_tab: 'music',
                  release_id: release.id,
                  release_slug: slug,
                  release_title: release.title,
                  is_latest: index === 0,
                })
              }
              className='relative flex min-h-16 items-center gap-3 px-4 py-2.5 transition-colors duration-subtle hover:bg-interactive-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus'
            >
              <ViewTransition
                name={releaseCoverTransitionName(slug)}
                share='jovie-morph'
                default='none'
              >
                <ArtworkFrame size={44} className='h-11 w-11 bg-surface-1'>
                  {/* Artwork is decorative: the link's accessible name comes from the
                    visible title + meta text (WCAG 2.5.3 label-in-name). */}
                  <ImageWithFallback
                    src={release.artworkUrl}
                    alt=''
                    fill
                    sizes='44px'
                    loading='lazy'
                    fetchPriority='low'
                    className={ARTWORK_FIT_CLASSNAME}
                    fallbackVariant='release'
                  />
                </ArtworkFrame>
              </ViewTransition>

              <div className='min-w-0 flex-1 space-y-px'>
                <div className='flex min-w-0 items-center gap-1.5'>
                  <span className='truncate text-mid font-medium leading-tight tracking-tight text-primary-token'>
                    {release.title}
                  </span>
                  {index === 0 ? (
                    <span className='inline-flex h-4 shrink-0 items-center rounded-full bg-btn-primary px-1.5 text-3xs font-semibold tracking-normal text-btn-primary-foreground'>
                      Latest
                    </span>
                  ) : null}
                  {release.releaseType === 'music_video' ? (
                    <span className='inline-flex h-4 shrink-0 items-center rounded-full bg-surface-1 px-1.5 text-3xs font-semibold tracking-normal text-secondary-token'>
                      Video
                    </span>
                  ) : null}
                </div>
                <p className='truncate text-2xs font-medium tracking-tight text-secondary-token'>
                  {meta}
                </p>
              </div>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
