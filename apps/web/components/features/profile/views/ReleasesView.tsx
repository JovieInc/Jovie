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
import { PROFILE_Z } from '@/lib/profile/z-index-constants';
import { cn } from '@/lib/utils';
import type { PublicRelease } from '../releases/types';

const YEAR_HEADER_THRESHOLD = 8;
const DEFERRED_ROW_START_INDEX = 12;

interface ReleaseYearGroup {
  readonly key: string;
  readonly year: string | null;
  readonly items: readonly {
    readonly release: PublicRelease;
    readonly globalIndex: number;
  }[];
}

function getReleaseYear(release: PublicRelease): string | null {
  if (!release.releaseDate) {
    return null;
  }

  const parsed = Date.parse(release.releaseDate);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  return new Date(parsed).getUTCFullYear().toString();
}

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
      [...releases]
        .filter(release => Boolean(release.slug))
        .sort(
          (left, right) => getReleaseSortTime(right) - getReleaseSortTime(left)
        ),
    [releases]
  );

  const { yearGroups, hasYearHeaders } = useMemo(() => {
    const distinctYears = new Set<string>();
    for (const release of visibleReleases) {
      const year = getReleaseYear(release);
      if (year) {
        distinctYears.add(year);
      }
    }

    const shouldGroupByYear =
      visibleReleases.length >= YEAR_HEADER_THRESHOLD &&
      distinctYears.size >= 2;

    if (!shouldGroupByYear) {
      return {
        hasYearHeaders: false,
        yearGroups: [
          {
            key: 'all',
            year: null,
            items: visibleReleases.map((release, globalIndex) => ({
              release,
              globalIndex,
            })),
          },
        ] as readonly ReleaseYearGroup[],
      };
    }

    const groups: {
      key: string;
      year: string | null;
      items: { release: PublicRelease; globalIndex: number }[];
    }[] = [];

    for (const [globalIndex, release] of visibleReleases.entries()) {
      const year = getReleaseYear(release);
      const groupKey = year ?? 'undated';
      const currentGroup = groups.at(-1);
      if (currentGroup && currentGroup.key === groupKey) {
        currentGroup.items.push({ release, globalIndex });
      } else {
        groups.push({
          key: groupKey,
          year,
          items: [{ release, globalIndex }],
        });
      }
    }

    return {
      hasYearHeaders: true,
      yearGroups: groups as readonly ReleaseYearGroup[],
    };
  }, [visibleReleases]);

  const getCollaborators = (release: PublicRelease) =>
    release.artistNames.filter(name => name.toLowerCase() !== ownerNameLower);

  const getReleaseMeta = (
    release: PublicRelease,
    includeYear: boolean
  ): string => {
    const collaborators = getCollaborators(release);
    const year = includeYear ? getReleaseYear(release) : null;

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
      className='border-y border-white/[0.075]'
      data-testid='profile-mode-drawer-releases'
    >
      {yearGroups.map((group, groupIndex) => {
        const showGroupHeader = hasYearHeaders && group.year !== null;
        const rows = group.items.map(({ release, globalIndex }, rowIndex) => {
          if (!release.slug) {
            return null;
          }

          const meta = getReleaseMeta(release, !showGroupHeader);

          return (
            <a
              key={release.id}
              href={`/${artistHandle}/${release.slug}`}
              onClick={() =>
                track('release_click', {
                  artist_id: artistId,
                  profile_id: artistId,
                  profile_slug: artistHandle,
                  handle: artistHandle,
                  current_route_tab: 'music',
                  release_id: release.id,
                  release_slug: release.slug,
                  release_title: release.title,
                  is_latest: globalIndex === 0,
                })
              }
              className={cn(
                'press group flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
                rowIndex > 0 && 'border-t border-white/[0.075]',
                globalIndex >= DEFERRED_ROW_START_INDEX &&
                  'profile-release-row-deferred'
              )}
            >
              <ViewTransition
                name={releaseCoverTransitionName(release.slug)}
                share='jovie-morph'
                default='none'
              >
                <ArtworkFrame size={44} className='h-11 w-11 bg-white/[0.04]'>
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
                  <span className='truncate text-mid font-medium leading-tight tracking-[-0.028em] text-white dark:text-white'>
                    {release.title}
                  </span>
                  {globalIndex === 0 ? (
                    <span className='inline-flex h-4 shrink-0 items-center rounded-full bg-white dark:bg-surface-1 px-1.5 text-3xs font-semibold tracking-normal text-black dark:text-white'>
                      Latest
                    </span>
                  ) : null}
                  {release.releaseType === 'music_video' ? (
                    <span className='inline-flex h-4 shrink-0 items-center rounded-full border border-white/8 bg-white/[0.04] px-1.5 text-3xs font-semibold tracking-normal text-white/64'>
                      Video
                    </span>
                  ) : null}
                </div>
                {/* white/42 falls under WCAG AA on dark profile surfaces; white/64
                    (already used by the Video badge above) clears 4.5:1. */}
                <p className='truncate text-2xs font-medium tracking-tight text-white/64'>
                  {meta}
                </p>
              </div>
            </a>
          );
        });

        if (!showGroupHeader) {
          return (
            <div
              key={group.key}
              className={cn(groupIndex > 0 && 'border-t border-white/[0.075]')}
            >
              {rows}
            </div>
          );
        }

        return (
          <section
            key={group.key}
            aria-label={group.year ?? undefined}
            className={cn(groupIndex > 0 && 'border-t border-white/[0.075]')}
            data-testid='release-year-group'
          >
            <h3
              className={cn(
                'profile-release-year-header sticky -top-px px-4 py-1.5 font-caption text-2xs font-medium tracking-[0.02em] text-white/64 tabular-nums',
                PROFILE_Z.STICKY_CHROME
              )}
              data-testid='release-year-header'
            >
              {group.year}
            </h3>
            <div>{rows}</div>
          </section>
        );
      })}
    </div>
  );
}
