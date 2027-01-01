'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ARTWORK_FIT_CLASSNAME } from '@/components/atoms/ArtworkFrame';
import { useReleaseAwareNow } from '@/hooks/useReleaseAwareNow';
import { buildSmartLinkPath } from '@/lib/discography/utils';
import { ProfileExampleLink } from './ProfileIllustration';
import { featuredArtLoadHints } from './pac/featured-art-hints';
import {
  formatShelfReleaseMeta,
  isLongShelfTitle,
  isShelfReleaseUpcoming,
  SHELF_LISTEN_CTA,
  SHELF_UPCOMING_CTA,
  shelfReleaseDay,
} from './profile-featured-shelf-copy';

export const PROFILE_SHELF_COVER_PX = 120;

export interface ProfileFeaturedShelfRelease {
  readonly title: string;
  readonly slug: string;
  readonly artworkUrl: string | null;
  readonly releaseType?: string | null;
  readonly releaseTimeZone?: string;
  readonly releaseDate?: Date | string | null;
}

interface ProfileFeaturedShelfProps {
  readonly artistHandle: string;
  readonly release: ProfileFeaturedShelfRelease;
  readonly renderMode?: 'interactive' | 'preview';
  readonly artPriority?: boolean;
}

/**
 * Phone Home lead (JOV-17949): a responsive cover, title, date and release link.
 * Replaces the large featured card. Cover art is never cropped, tinted or
 * covered. A missing picture drops the square; the copy takes the full width.
 */
export function ProfileFeaturedShelf({
  artistHandle,
  release,
  renderMode = 'interactive',
  artPriority = false,
}: Readonly<ProfileFeaturedShelfProps>) {
  const now = useReleaseAwareNow(
    shelfReleaseDay(release.releaseDate, release.releaseTimeZone)
  );
  const upcoming = isShelfReleaseUpcoming(
    release.releaseDate,
    now,
    release.releaseTimeZone
  );
  const [artFailed, setArtFailed] = useState(false);
  const artRef = useRef<HTMLImageElement | null>(null);
  const artworkUrl = release.artworkUrl?.trim() ? release.artworkUrl : null;
  const showArt = Boolean(artworkUrl) && !artFailed;
  const href = buildSmartLinkPath(artistHandle, release.slug);
  const hints = featuredArtLoadHints(renderMode === 'interactive', artPriority);
  const longTitle = isLongShelfTitle(release.title);

  useEffect(() => {
    const node = artRef.current;
    if (!showArt || !node) return;
    const dropEmptyCover = () => {
      if (node.naturalWidth === 0) setArtFailed(true);
    };
    const dropBrokenCover = () => setArtFailed(true);
    node.addEventListener('error', dropBrokenCover);
    node.addEventListener('load', dropEmptyCover);
    if (node.complete) dropEmptyCover();
    return () => {
      node.removeEventListener('error', dropBrokenCover);
      node.removeEventListener('load', dropEmptyCover);
    };
  }, [artworkUrl, showArt]);

  return (
    <section
      className='profile-featured-shelf profile-lead'
      data-testid='profile-featured-shelf'
      data-artwork={showArt ? 'present' : 'none'}
      aria-label={release.title}
    >
      {showArt ? (
        <div
          className='profile-featured-shelf-cover profile-lead-media'
          data-testid='profile-featured-shelf-cover'
        >
          {/* unoptimized keeps a small file at its own pixel size. CSS then
              caps the painted cover at 120px or the file's own size. */}
          <Image
            ref={artRef}
            src={artworkUrl ?? ''}
            alt={`${release.title} artwork`}
            width={PROFILE_SHELF_COVER_PX}
            height={PROFILE_SHELF_COVER_PX}
            unoptimized
            className={ARTWORK_FIT_CLASSNAME}
            data-testid='profile-featured-shelf-art'
            {...hints}
          />
        </div>
      ) : null}
      <div className='profile-featured-shelf-copy profile-lead-copy'>
        <div className='min-w-0'>
          <h2
            className='profile-featured-shelf-title text-balance'
            data-long={longTitle ? 'true' : undefined}
            data-testid='profile-featured-shelf-title'
          >
            {release.title}
          </h2>
          <p
            className='profile-featured-shelf-meta'
            data-testid='profile-featured-shelf-meta'
          >
            {formatShelfReleaseMeta(
              release.releaseType,
              release.releaseDate,
              now,
              release.title
            )}
          </p>
        </div>
        <ProfileExampleLink
          href={href}
          prefetch={renderMode === 'preview' ? false : null}
          aria-label={
            !upcoming && renderMode === 'preview' ? 'Listen now' : undefined
          }
          className='profile-featured-shelf-listen'
          data-testid='profile-featured-shelf-listen'
        >
          {upcoming ? SHELF_UPCOMING_CTA : SHELF_LISTEN_CTA}
        </ProfileExampleLink>
      </div>
    </section>
  );
}
