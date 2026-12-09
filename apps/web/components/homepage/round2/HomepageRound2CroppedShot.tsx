import type { CSSProperties } from 'react';
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { ImageryStage } from '@/components/marketing/ImageryStage';
import type { HomepageRound2ImageCrop } from '@/data/homepageRound2Media';
import { round2MarketingImage } from '@/data/homepageRound2Media';
import { cn } from '@/lib/utils';

export function HomepageRound2CroppedShot({
  scenarioId,
  alt,
  crop,
  device,
  sizes,
  className,
  fadeBottom = false,
  priority = false,
}: Readonly<{
  scenarioId: string;
  alt: string;
  crop?: HomepageRound2ImageCrop;
  device: 'desktop' | 'phone';
  sizes: string;
  className?: string;
  fadeBottom?: boolean;
  priority?: boolean;
}>) {
  const image = round2MarketingImage(scenarioId);
  const inset = crop?.inset;
  const visibleHeightRatio = inset ? (100 - inset.top - inset.bottom) / 100 : 1;
  const visibleWidthRatio = inset ? (100 - inset.left - inset.right) / 100 : 1;
  const cropStyle: CSSProperties | undefined = inset
    ? {
        aspectRatio: `${image.width * visibleWidthRatio} / ${
          image.height * visibleHeightRatio
        }`,
      }
    : undefined;

  return (
    <div className={cn('homepage-r2-shot', className)} data-device={device}>
      <div className='homepage-r2-shot__frame' data-fade-bottom={fadeBottom}>
        <div
          className={cn(
            'homepage-r2-shot__crop',
            inset ? 'homepage-r2-shot__crop--inset' : null
          )}
          style={cropStyle}
        >
          <ImageryStage
            alt={alt}
            className='homepage-r2-shot__img'
            height={image.height}
            loading={priority ? undefined : 'lazy'}
            priority={priority}
            quality={85}
            sizes={sizes}
            src={image.publicUrl}
            style={
              inset
                ? {
                    clipPath: `inset(${inset.top}% ${inset.right}% ${inset.bottom}% ${inset.left}%)`,
                  }
                : undefined
            }
            width={image.width}
          />
        </div>
      </div>
    </div>
  );
}
