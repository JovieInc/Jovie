'use client';

import { getImageProps } from 'next/image';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import type { ProductShotImage } from '@/lib/screenshots/product-shots';
import { useIdleReady } from './useIdleReady';

const QUALITY = 85;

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
  const phone = shot.mobile
    ? getImageProps({
        src: shot.mobile.webp,
        alt: shot.alt,
        width: shot.mobile.width,
        height: shot.mobile.height,
        sizes: '100vw',
        quality: QUALITY,
      }).props
    : null;

  return (
    <picture>
      {phone ? (
        <source
          media='(max-width: 47.99rem)'
          srcSet={phone.srcSet}
          sizes={phone.sizes}
          width={phone.width}
          height={phone.height}
        />
      ) : null}
      <ImageryStage
        src={shot.webp}
        alt={shot.alt}
        width={shot.width}
        height={shot.height}
        sizes={sizes}
        quality={QUALITY}
        loading={ready ? 'eager' : 'lazy'}
        className={className}
      />
    </picture>
  );
}
