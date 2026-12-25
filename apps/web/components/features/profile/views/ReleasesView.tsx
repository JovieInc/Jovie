'use client';

// @coverage-via apps/web/tests/unit/profile/ReleasesView.test.tsx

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

/**
 * Source size for the 44px row cover. A fixed width makes `next/image` emit
 * two candidates (64px at 1x, 128px at 2x). `fill` with `sizes='44px'` lists
 * every configured width up to 2880px, which was over half of the HTML on a
 * large catalog (JOV-17681).
 */
const RELEASE_COVER_IMAGE_PX = 64;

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

function getReleaseSortTime(release: PublicRelease): number {
  if (!release.releaseDate) {
    return 0;
  }

  const parsed = Date.parse(release.releaseDate);
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface ReleasesViewProps {
  readonly releases: readonly PublicRelease[];
  readonly artistId: string;
  readonly artistHandle: string;
  readonly artistName: string;
  /** Analytics tab the rows report (`release_click.current_route_tab`). */
  readonly routeTab?: 'music' | 'home';
  /** Marks the newest row "Latest". Off where the latest is featured above. */
  readonly showLatestBadge?: boolean;
  readonly dataTestId?: string;
}

export function ReleasesView({
  releases,
  artistId,
  artistHandle,
  artistName,
  routeTab = 'music',
  showLatestBadge = true,
  dataTestId = 'profile-mode-drawer-releases',
}: ReleasesViewProps) {
  const ownerNameLower = artistName.toLowerCase();
  const visibleReleases = useMemo(
    () =>
      [...releases]
        .filter(release => Boolean(release.slug))
        .sort(
          (left, right) => getReleaseSortTime(right) - getReleaseSortTime(left)
        ),
    [releases]
  );

  const yearHeaderSet = useMemo(() => {
    const years = new Set(
      visibleReleases
        .map(release =>
          release.releaseDate
            ? new Date(release.releaseDate).getUTCFullYear().toString()
            : null
        )
        .filter(Boolean)
    );

    if (visibleReleases.length < YEAR_HEADER_THRESHOLD || years.size < 2) {
      return new Set<string>();
    }

    const headers = new Set<string>();
    let previousYear: string | null = null;

    for (const release of visibleReleases) {
      const year = release.releaseDate
        ? new Date(release.releaseDate).getUTCFullYear().toString()
        : null;
      if (year && year !== previousYear) {
        headers.add(release.id);
        previousYear = year;
      }
    }

    return headers;
  }, [visibleReleases]);

  const getCollaborators = (release: PublicRelease) =>
    release.artistNames.filter(name => name.toLowerCase() !== ownerNameLower);

  const getReleaseMeta = (release: PublicRelease): string => {
    const collaborators = getCollaborators(release);
    const year = release.releaseDate
      ? new Date(release.releaseDate).getUTCFullYear().toString()
      : null;

    return [
      collaborators.length > 0 ? formatReleaseArtistLine(collaborators) : null,
      formatReleaseType(release.releaseType),
      year,
    ]
      .filter(Boolean)
      .join(' • ');
  };

  return (
    <div
      className='border-y border-subtle [contain:layout_style]'
      data-testid={dataTestId}
    >
      {visibleReleases.map((release, index) => {
        if (!release.slug) {
          return null;
        }

        const year = release.releaseDate
          ? new Date(release.releaseDate).getUTCFullYear().toString()
          : null;
        const showHeader = yearHeaderSet.has(release.id);
        const meta = getReleaseMeta(release);

        return (
          <div key={release.id}>
            {showHeader ? (
              <div
                className='font-caption px-4 pb-2 pt-5 text-2xs font-medium tracking-[0.02em] text-on-media/30'
                data-testid='release-year-header'
              >
                {year}
              </div>
            ) : null}

            <a
              href={`/${artistHandle}/${release.slug}`}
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
                  is_latest: showLatestBadge && index === 0,
                })
              }
              className='profile-release-row group flex min-h-16 items-center gap-3 border-t border-subtle px-4 py-2.5 first:border-t-0 transition-colors duration-subtle hover:bg-on-media/3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent'
            >
              <ViewTransition
                name={releaseCoverTransitionName(release.slug)}
                share='jovie-morph'
                default='none'
              >
                <ArtworkFrame size={44} className='h-11 w-11 bg-on-media/5'>
                  {/* Artwork is decorative: the link's accessible name comes from the
                    visible title + meta text (WCAG 2.5.3 label-in-name). */}
                  <ImageWithFallback
                    src={release.artworkUrl}
                    alt=''
                    width={RELEASE_COVER_IMAGE_PX}
                    height={RELEASE_COVER_IMAGE_PX}
                    loading='lazy'
                    fetchPriority='low'
                    className={`h-full w-full ${ARTWORK_FIT_CLASSNAME}`}
                    fallbackVariant='release'
                  />
                </ArtworkFrame>
              </ViewTransition>

              <div className='min-w-0 flex-1 space-y-px'>
                <div className='flex min-w-0 items-center gap-1.5'>
                  <span
                    className='truncate text-mid font-medium leading-tight tracking-[-0.028em] text-on-media'
                    title={release.title}
                  >
                    {release.title}
                  </span>
                  {showLatestBadge && index === 0 ? (
                    <span className='inline-flex h-4 shrink-0 items-center rounded-full bg-btn-primary px-1.5 text-3xs font-semibold tracking-normal text-btn-primary-foreground'>
                      Latest
                    </span>
                  ) : null}
                  {release.releaseType === 'music_video' ? (
                    <span className='inline-flex h-4 shrink-0 items-center rounded-full bg-on-media/5 px-1.5 text-3xs font-semibold tracking-normal text-on-media/65'>
                      Video
                    </span>
                  ) : null}
                </div>
                {/* 42% on-media falls under WCAG AA on dark profile surfaces;
                    65% (already used by the Video badge above) clears 4.5:1. */}
                <p className='truncate text-2xs font-medium tracking-tight text-on-media/65'>
                  {meta}
                </p>
              </div>
            </a>
          </div>
        );
      })}
    </div>
  );
}
