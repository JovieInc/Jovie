/**
 * The four ad placements. Mirrors apps/web/lib/retargeting/layouts.ts, which
 * this package cannot import; 4:5 portrait is the primary composition.
 */
export const AD_SIZES = [
  { key: 'square', width: 1080, height: 1080 },
  { key: 'portrait', width: 1080, height: 1350 },
  { key: 'story', width: 1080, height: 1920 },
  { key: 'landscape', width: 1200, height: 628 },
] as const;

export type AdSize = (typeof AD_SIZES)[number];
export type AdSizeKey = AdSize['key'];

export function adSize(key: AdSizeKey): AdSize {
  const size = AD_SIZES.find(candidate => candidate.key === key);
  if (!size) throw new Error(`Unknown ad size: ${key}`);
  return size;
}
