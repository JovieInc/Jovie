import { describe, expect, it } from 'vitest';
import { dominantHue } from './cover-hue';

type Rgb = readonly [number, number, number];
const cover = (...areas: readonly (readonly [Rgb, number])[]) =>
  areas.flatMap(([rgb, count]) =>
    Array.from({ length: count }, () => [...rgb, 255]).flat()
  );

const PINK: Rgb = [230, 60, 140];
const BLUE: Rgb = [40, 90, 200];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

describe('dominantHue', () => {
  it('picks the one hue that carries the most colour, not the average', () => {
    const hue = dominantHue(cover([PINK, 60], [BLUE, 40]));
    expect(hue).toBeGreaterThanOrEqual(315);
    expect(hue).toBeLessThanOrEqual(345);
  });

  it('ignores a white border and black areas around the colour', () => {
    const hue = dominantHue(cover([WHITE, 40], [BLACK, 40], [BLUE, 20]));
    expect(hue).toBeGreaterThanOrEqual(210);
    expect(hue).toBeLessThanOrEqual(240);
  });

  it('keeps red whole across the 0 and 360 degree seam', () => {
    const hue = dominantHue(
      cover([[220, 20, 35], 30], [[220, 35, 20], 30], [BLUE, 35])
    );
    expect(hue).not.toBeNull();
    expect(Math.min(hue ?? 180, 360 - (hue ?? 180))).toBeLessThanOrEqual(15);
  });

  it('returns null for a black and white cover or no pixels', () => {
    expect(dominantHue(cover([WHITE, 10], [BLACK, 90]))).toBeNull();
    expect(dominantHue([])).toBeNull();
  });
});
