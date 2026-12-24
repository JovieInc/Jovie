'use client';

import { ImageryStage } from '@/components/marketing/ImageryStage';
import type { ProductShotImage } from '@/lib/screenshots/product-shots';
import { useIdleReady } from './useIdleReady';

interface ArtistNotificationsPictureProps {
  readonly shot: Pick<
    ProductShotImage,
    'alt' | 'webp' | 'width' | 'height' | 'mobile'
  >;
  readonly sizes: string;
  readonly className?: string;
}

/**
 * One registered product render, loaded after the first screen. A shot with a
 * phone capture swaps to it below 48rem.
 */
export function ArtistNotificationsPicture({
  shot,
  sizes,
  className,
}: Readonly<ArtistNotificationsPictureProps>) {
  const ready = useIdleReady();

  return (
    <picture>
      {shot.mobile ? (
        <source
          media='(max-width: 47.99rem)'
          srcSet={shot.mobile.webp}
          width={shot.mobile.width}
          height={shot.mobile.height}
        />
      ) : null}
      <ImageryStage
        src={shot.webp}
        alt={shot.alt}
        width={shot.width}
        height={shot.height}
        sizes={sizes}
        quality={85}
        loading={ready ? 'eager' : 'lazy'}
        className={className}
      />
    </picture>
  );
}
