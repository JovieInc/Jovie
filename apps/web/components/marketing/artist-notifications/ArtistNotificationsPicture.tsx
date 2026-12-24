'use client';

import { ImageryStage } from '@/components/marketing/ImageryStage';
import type { ProductShotImage } from '@/lib/screenshots/product-shots';
import { useIdleReady } from './useIdleReady';

interface ArtistNotificationsPictureProps {
  readonly shot: Pick<ProductShotImage, 'alt' | 'webp' | 'width' | 'height'>;
  readonly sizes: string;
  readonly className?: string;
}

/** One registered product render, loaded after the first screen. */
export function ArtistNotificationsPicture({
  shot,
  sizes,
  className,
}: Readonly<ArtistNotificationsPictureProps>) {
  const ready = useIdleReady();

  return (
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
  );
}
