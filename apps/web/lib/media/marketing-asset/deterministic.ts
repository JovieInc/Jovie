import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { type BannedAssetConfig, findBannedAsset } from './banned';
import {
  ASPECT_TOLERANCE,
  BRAND_HUES,
  EARTH_HUE_RANGE_DEG,
  HUE_TOLERANCE_DEG,
  MARKETING_ASSET_MAX_BYTES,
  MARKETING_ASSET_MIME_TYPES,
  MARKETING_ASSET_POLICY,
  type MarketingAssetKind,
  MIN_ON_PALETTE_SHARE,
  NEUTRAL_LIGHTNESS_MAX,
  NEUTRAL_LIGHTNESS_MIN,
  NEUTRAL_SATURATION_MAX,
} from './policy';

export interface LintViolation {
  readonly rule:
    | 'file-type'
    | 'file-size'
    | 'unreadable'
    | 'aspect'
    | 'min-size'
    | 'banned-asset'
    | 'color-weight'
    | 'product-ui-screenshot'
    | 'identifiable-face'
    | 'visible-cables'
    | 'text-over-text';
  readonly message: string;
}

export interface ColorWeight {
  readonly onPaletteShare: number;
  readonly earthShare: number;
}

/** RGB 0-255 to HSL: hue degrees, saturation and lightness 0-1. */
export function rgbToHsl(
  r: number,
  g: number,
  b: number
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = delta / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / delta) % 6;
  else if (max === gn) h = (bn - rn) / delta + 2;
  else h = (rn - gn) / delta + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

export function isOnPalette(h: number, s: number, l: number): boolean {
  if (
    s <= NEUTRAL_SATURATION_MAX ||
    l <= NEUTRAL_LIGHTNESS_MIN ||
    l >= NEUTRAL_LIGHTNESS_MAX
  ) {
    return true;
  }
  return Object.values(BRAND_HUES).some(
    brand => hueDistance(h, brand) <= HUE_TOLERANCE_DEG
  );
}

function isEarth(h: number, s: number, l: number): boolean {
  return (
    s > NEUTRAL_SATURATION_MAX &&
    l > NEUTRAL_LIGHTNESS_MIN &&
    l < NEUTRAL_LIGHTNESS_MAX &&
    h >= EARTH_HUE_RANGE_DEG[0] &&
    h <= EARTH_HUE_RANGE_DEG[1]
  );
}

/** Deterministic colour weight from raw RGB pixels (3 bytes per pixel). */
export function computeColorWeight(rgb: Uint8Array): ColorWeight {
  const total = Math.floor(rgb.length / 3);
  if (total === 0) return { onPaletteShare: 0, earthShare: 0 };
  let onPalette = 0;
  let earth = 0;
  for (let i = 0; i < total; i += 1) {
    const { h, s, l } = rgbToHsl(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    if (isOnPalette(h, s, l)) onPalette += 1;
    else if (isEarth(h, s, l)) earth += 1;
  }
  return { onPaletteShare: onPalette / total, earthShare: earth / total };
}

export interface DeterministicInput {
  readonly bytes: Buffer;
  readonly fileName: string;
  readonly mimeType: string;
  readonly kind: MarketingAssetKind;
  readonly title?: string | null;
  readonly bannedAssets?: BannedAssetConfig;
}

export interface DeterministicResult {
  readonly violations: readonly LintViolation[];
  readonly sha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly color: ColorWeight | null;
}

export async function runDeterministicChecks(
  input: DeterministicInput
): Promise<DeterministicResult> {
  const violations: LintViolation[] = [];
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const empty = { sha256, width: null, height: null, color: null };

  if (
    !(MARKETING_ASSET_MIME_TYPES as readonly string[]).includes(input.mimeType)
  ) {
    violations.push({
      rule: 'file-type',
      message: `${input.mimeType || 'unknown type'} is not accepted; use JPEG, PNG, WebP or AVIF`,
    });
  }
  if (input.bytes.length > MARKETING_ASSET_MAX_BYTES) {
    violations.push({
      rule: 'file-size',
      message: `file is ${input.bytes.length} bytes; the limit is ${MARKETING_ASSET_MAX_BYTES}`,
    });
  }

  const banned = findBannedAsset(
    { fileName: input.fileName, title: input.title, sha256 },
    input.bannedAssets
  );
  if (banned) violations.push({ rule: 'banned-asset', message: banned });

  if (violations.some(v => v.rule === 'file-type' || v.rule === 'file-size')) {
    return { violations, ...empty };
  }

  let width: number;
  let height: number;
  let rgb: Buffer;
  try {
    const meta = await sharp(input.bytes).metadata();
    // EXIF orientation 5-8 swaps the displayed axes.
    const rotated = (meta.orientation ?? 1) >= 5;
    width = (rotated ? meta.height : meta.width) ?? 0;
    height = (rotated ? meta.width : meta.height) ?? 0;
    if (width <= 0 || height <= 0) throw new Error('no dimensions');
    rgb = await sharp(input.bytes)
      .rotate()
      .resize(96, 96, { fit: 'inside' })
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer();
  } catch {
    violations.push({
      rule: 'unreadable',
      message: 'image could not be decoded',
    });
    return { violations, ...empty };
  }

  const policy = MARKETING_ASSET_POLICY[input.kind];
  if (width < policy.minWidth || height < policy.minHeight) {
    violations.push({
      rule: 'min-size',
      message: `${width}x${height} is below the ${policy.minWidth}x${policy.minHeight} minimum for ${input.kind}`,
    });
  }
  if (policy.aspect !== null) {
    const actual = width / height;
    if (Math.abs(actual - policy.aspect) / policy.aspect > ASPECT_TOLERANCE) {
      violations.push({
        rule: 'aspect',
        message: `aspect ${actual.toFixed(3)}:1 does not match the required ${policy.aspect}:1 for ${input.kind}`,
      });
    }
  }

  const color = computeColorWeight(rgb);
  if (color.onPaletteShare < MIN_ON_PALETTE_SHARE) {
    violations.push({
      rule: 'color-weight',
      message: `${Math.round(color.onPaletteShare * 100)}% of pixels are grayscale or brand ion/ultra/pulse; ${Math.round(MIN_ON_PALETTE_SHARE * 100)}% required (${Math.round(color.earthShare * 100)}% earth-toned)`,
    });
  }

  return { violations, sha256, width, height, color };
}
