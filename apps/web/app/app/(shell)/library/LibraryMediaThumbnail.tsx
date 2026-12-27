'use client';

import { FileText } from 'lucide-react';
import Image from 'next/image';
import { ArtworkFallbackTile } from '@/components/atoms/ArtworkFallbackTile';
import {
  ARTWORK_FIT_CLASSNAME,
  ArtworkFrame,
} from '@/components/atoms/ArtworkFrame';
import { useSmallCover } from '@/components/shell/small-cover';
import { TableArtwork } from '@/components/shell/TableArtwork';
import { cn } from '@/lib/utils';
import { getLibraryItemKind, type LibraryReleaseAsset } from './library-data';

export type LibraryThumbnailSize = 'card' | 'row' | 'drawer';

function libraryArtworkFrameSize(
  size: LibraryThumbnailSize
): 'thumbnail' | 'hero' | 'default' {
  if (size === 'row') return 'thumbnail';
  if (size === 'drawer') return 'hero';
  return 'default';
}

export interface LibraryMediaThumbnailProps {
  readonly asset: LibraryReleaseAsset;
  readonly size?: LibraryThumbnailSize;
  readonly className?: string;
}

function PlainArtworkImage({
  src,
  slot,
  className,
}: {
  readonly src: string;
  readonly slot: number;
  readonly className: string;
}) {
  const { url, retryOriginal } = useSmallCover(src, slot);
  return (
    <Image
      src={url}
      alt=''
      width={slot}
      height={slot}
      className={className}
      loading={slot === 48 ? 'lazy' : 'eager'}
      unoptimized
      onError={retryOriginal}
    />
  );
}

function LibraryArtworkImage({
  asset,
  size,
}: {
  readonly asset: LibraryReleaseAsset;
  readonly size: LibraryThumbnailSize;
}) {
  const sizeClasses = {
    card: 'h-full w-full',
    row: 'h-full w-full',
    drawer: 'h-full w-full',
  } satisfies Record<LibraryThumbnailSize, string>;

  if (
    asset.artworkUrl &&
    size === 'row' &&
    getLibraryItemKind(asset) === 'release'
  )
    return <TableArtwork src={asset.artworkUrl} title={asset.title} />;
  if (asset.artworkUrl) {
    return (
      <PlainArtworkImage
        key={asset.artworkUrl}
        src={asset.artworkUrl}
        slot={size === 'row' ? 48 : 320}
        className={cn(ARTWORK_FIT_CLASSNAME, sizeClasses[size])}
      />
    );
  }

  if (asset.itemKind === 'document') {
    const excerpt = asset.description?.trim().slice(0, 240);
    return (
      <span
        aria-hidden='true'
        className={cn(
          'flex h-full w-full flex-col bg-surface-1 text-secondary-token',
          size === 'card' && excerpt
            ? 'items-start gap-3 p-4'
            : 'items-center justify-center'
        )}
      >
        <FileText className={size === 'row' ? 'size-4' : 'size-5 shrink-0'} />
        {size === 'card' && excerpt ? (
          <span className='line-clamp-4 w-full whitespace-pre-line break-words text-left text-xs font-normal leading-5'>
            {excerpt}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <ArtworkFallbackTile
      seed={asset.title}
      size={libraryArtworkFrameSize(size)}
      iconClassName={size === 'row' ? 'h-4 w-4' : 'h-[36%] w-[36%]'}
    />
  );
}

export function LibraryMediaThumbnail({
  asset,
  size = 'card',
  className,
}: LibraryMediaThumbnailProps) {
  const artworkFrameSize = libraryArtworkFrameSize(size);

  return (
    <ArtworkFrame
      size={artworkFrameSize}
      className={cn(
        'system-b-library-media-thumbnail h-full w-full',
        className
      )}
      data-testid={`library-media-thumbnail-${asset.id}`}
      data-preview-mode='static'
    >
      <LibraryArtworkImage asset={asset} size={size} />
    </ArtworkFrame>
  );
}
