'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ARTWORK_FIT_CLASSNAME } from '@/components/atoms/ArtworkFrame';
import { featuredArtLoadHints } from './pac/featured-art-hints';
import {
  formatShelfReleaseMeta,
  isLongShelfTitle,
} from './profile-featured-shelf-copy';

export const PROFILE_SHELF_COVER_PX = 148;

export interface ProfileFeaturedShelfRelease {
  readonly title: string;
  readonly slug: string;
  readonly artworkUrl: string | null;
  readonly releaseType?: string | null;
  readonly releaseDate?: Date | string | null;
}

interface ProfileFeaturedShelfProps {
  readonly artistHandle: string;
  readonly release: ProfileFeaturedShelfRelease;
  readonly renderMode?: 'interactive' | 'preview';
  readonly artPriority?: boolean;
}

/**
 * Phone Home lead (JOV-17949): a 148px cover, title, date line and Listen.
 * Replaces the large featured card. Cover art is never cropped, tinted or
 * covered. A missing picture drops the square; the words and a full-width
 * Listen take the space.
 */
export function ProfileFeaturedShelf({
  artistHandle,
  release,
  renderMode = 'interactive',
  artPriority = false,
}: Readonly<ProfileFeaturedShelfProps>) {
  const [artFailed, setArtFailed] = useState(false);
  const artRef = useRef<HTMLImageElement | null>(null);
  const artworkUrl = release.artworkUrl?.trim() ? release.artworkUrl : null;
  const showArt = Boolean(artworkUrl) && !artFailed;
  const href = `/${artistHandle}/${release.slug}`;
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
      className='profile-featured-shelf'
      data-testid='profile-featured-shelf'
      data-artwork={showArt ? 'present' : 'none'}
      aria-label={release.title}
    >
      {showArt ? (
        <div
          className='profile-featured-shelf-cover'
          data-testid='profile-featured-shelf-cover'
        >
          {/* Native img keeps a small file at its own size inside the 148px
              square. next/image would reserve and paint the slot size. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={artRef}
            src={artworkUrl ?? undefined}
            alt=''
            width={PROFILE_SHELF_COVER_PX}
            height={PROFILE_SHELF_COVER_PX}
            className={ARTWORK_FIT_CLASSNAME}
            data-testid='profile-featured-shelf-art'
            {...hints}
          />
        </div>
      ) : null}
      <div className='profile-featured-shelf-copy'>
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
            {formatShelfReleaseMeta(release.releaseType, release.releaseDate)}
          </p>
        </div>
        {renderMode === 'preview' ? (
          <span
            className='profile-featured-shelf-listen'
            data-testid='profile-featured-shelf-listen'
          >
            Listen
          </span>
        ) : (
          <Link
            href={href}
            className='profile-featured-shelf-listen'
            data-testid='profile-featured-shelf-listen'
          >
            Listen
          </Link>
        )}
      </div>
    </section>
  );
}
