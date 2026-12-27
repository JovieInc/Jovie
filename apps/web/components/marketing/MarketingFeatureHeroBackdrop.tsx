import { ImageryStage } from './ImageryStage';

/**
 * The page's own picture, out of focus behind the product, in place of the
 * feature hero's soft light (Tim, 2026-12-24). Each file is baked by
 * scripts/demo-artists/render-hero-backdrops.py for the size the hero draws
 * it at (MarketingFeatureHero.css); never blur it in CSS.
 */
const BACKDROP_SRC = {
  'rainy-window': '/img/demo-artists/ivo-lindqvist/backdrops/rainy-window.webp',
  'night-ferry': '/img/demo-artists/ivo-lindqvist/backdrops/night-ferry.webp',
  'white-building':
    '/img/demo-artists/ivo-lindqvist/backdrops/white-building.webp',
} as const;

export type MarketingFeatureHeroBackdropPicture = keyof typeof BACKDROP_SRC;

export const MARKETING_FEATURE_HERO_BACKDROPS = Object.keys(
  BACKDROP_SRC
) as MarketingFeatureHeroBackdropPicture[];

/** Pixel size of every baked backdrop file. */
const BACKDROP_FILE_PX = 640;

export function MarketingFeatureHeroBackdrop({
  picture,
}: Readonly<{ picture: MarketingFeatureHeroBackdropPicture }>) {
  return (
    <div aria-hidden='true' className='marketing-feature-hero__backdrop'>
      <ImageryStage
        src={BACKDROP_SRC[picture]}
        alt=''
        width={BACKDROP_FILE_PX}
        height={BACKDROP_FILE_PX}
        unoptimized
      />
    </div>
  );
}
