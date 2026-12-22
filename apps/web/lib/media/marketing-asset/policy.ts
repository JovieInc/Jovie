/**
 * Taste policy for marketing photos and art (hero plates, editorial and
 * What's new art, release artwork). One config, read by the deterministic
 * checks, the vision judge and the upload route. Public-safe rules only:
 * private art direction stays outside this repo.
 */

export const MARKETING_ASSET_KINDS = [
  'hero-plate',
  'editorial-cover',
  'whats-new-art',
  'release-artwork',
  'retargeting-creative',
] as const;

export type MarketingAssetKind = (typeof MARKETING_ASSET_KINDS)[number];

export interface MarketingAssetKindPolicy {
  /** width / height the asset must match, or null when the slot is free. */
  readonly aspect: number | null;
  readonly minWidth: number;
  readonly minHeight: number;
}

/** Relative tolerance on the aspect ratio (1% absorbs rounding to pixels). */
export const ASPECT_TOLERANCE = 0.01;

export const MARKETING_ASSET_POLICY: Readonly<
  Record<MarketingAssetKind, MarketingAssetKindPolicy>
> = {
  'hero-plate': { aspect: null, minWidth: 1920, minHeight: 1080 },
  'editorial-cover': { aspect: 2.4, minWidth: 2400, minHeight: 1000 },
  'whats-new-art': { aspect: null, minWidth: 1200, minHeight: 630 },
  'release-artwork': { aspect: 1, minWidth: 1500, minHeight: 1500 },
  /** One package renders 1:1, 4:5, 9:16 and 1.91:1; the renderer pins each size. */
  'retargeting-creative': { aspect: null, minWidth: 1080, minHeight: 628 },
};

/** Largest accepted upload; matches the 4.5 MB-free direct-to-blob budget. */
export const MARKETING_ASSET_MAX_BYTES = 25 * 1024 * 1024;

export const MARKETING_ASSET_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;

/**
 * Brand hues in degrees (design.tokens.json accent.ion, accent.ultra, accent.pulse, as HSL hue). A pixel passes when it is near-neutral or
 * within HUE_TOLERANCE of one of these.
 */
export const BRAND_HUES = {
  ion: 200,
  ultra: 264,
  pulse: 319,
} as const;

export const HUE_TOLERANCE_DEG = 22;
/** Below this HSL saturation a pixel reads as grayscale. */
export const NEUTRAL_SATURATION_MAX = 0.14;
/** Near-black and near-white pixels carry no hue worth judging. */
export const NEUTRAL_LIGHTNESS_MIN = 0.04;
export const NEUTRAL_LIGHTNESS_MAX = 0.96;
/** Share of pixels that must be neutral or brand-hued. */
export const MIN_ON_PALETTE_SHARE = 0.9;
/** Earth tones: orange through olive. Reported separately for the message. */
export const EARTH_HUE_RANGE_DEG = [12, 75] as const;

/** Vision flags below this confidence are advisory, not blocking. */
export const VISION_BLOCK_CONFIDENCE = 0.6;
