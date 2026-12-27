'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { ArtworkFallbackTile } from '@/components/atoms/ArtworkFallbackTile';
import {
  ARTWORK_FIT_CLASSNAME,
  ArtworkFrame,
} from '@/components/atoms/ArtworkFrame';
import { cn } from '@/lib/utils';

interface ReleaseArtworkThumbProps {
  readonly src: string | null | undefined;
  readonly alt: string;
  /** Pixel size (used for both width/height and Next.js sizes hint) */
  readonly size?: number;
  /** Fill the column instead; `size` stays the largest width it is drawn at. */
  readonly fluid?: boolean;
  /** Additional classes on the outer container */
  readonly className?: string;
  /** Icon size class for the fallback AudioLines icon */
  readonly fallbackIconClass?: string;
}

/**
 * Square artwork thumbnail with rounded corners.
 * Shows an AudioLines fallback icon when:
 * - No src is provided
 * - The image fails to load (404, CORS, expired CDN URL, etc.)
 */
export function ReleaseArtworkThumb({
  src,
  alt,
  size = 40,
  fluid = false,
  className,
  fallbackIconClass = 'h-5 w-5',
}: ReleaseArtworkThumbProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  return (
    <ArtworkFrame
      size={size}
      className={cn('bg-surface-2', fluid && 'aspect-square w-full', className)}
      style={fluid ? undefined : { width: size, height: size }}
    >
      {src && !imgError ? (
        <Image
          src={src}
          alt={alt}
          fill
          className={ARTWORK_FIT_CLASSNAME}
          sizes={`${size}px`}
          onError={() => setImgError(true)}
        />
      ) : (
        <ArtworkFallbackTile
          seed={alt}
          label={alt}
          iconClassName={fallbackIconClass}
        />
      )}
    </ArtworkFrame>
  );
}
