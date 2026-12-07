import { createRequire } from 'node:module';
import { ORANGE_HUE, rgbToHsl } from './color.mjs';
import { SAMPLE_WIDTH } from './images.mjs';

const requireFromWeb = createRequire(
  new URL('../../../apps/web/package.json', import.meta.url)
);
const MIN_PALETTE_SHARE = 0.9;
const MIN_ACCENT_SHARE = 0.04;
const MAX_NEUTRAL_CHROMA = 12;

function hueFamily(hue) {
  if (hue < ORANGE_HUE.min || hue >= 345) return 'red';
  if (hue <= ORANGE_HUE.max) return 'orange';
  if (hue < 75) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 190) return 'cyan';
  if (hue < 250) return 'ion';
  if (hue < 290) return 'ultra';
  return 'pulse';
}

const palette = ['ion', 'ultra', 'pulse'];

/** Score interleaved sRGB pixels after compositing onto the display background. */
export function scoreMediaPixels(data) {
  if (data.length === 0 || data.length % 3 !== 0) {
    throw new TypeError('Expected a non-empty RGB pixel buffer');
  }
  const pixels = data.length / 3;
  const histogram = {
    gray: 0,
    ion: 0,
    ultra: 0,
    pulse: 0,
    red: 0,
    orange: 0,
    yellow: 0,
    green: 0,
    cyan: 0,
  };
  for (let offset = 0; offset < data.length; offset += 3) {
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const family =
      Math.max(r, g, b) - Math.min(r, g, b) <= MAX_NEUTRAL_CHROMA
        ? 'gray'
        : hueFamily(rgbToHsl(r, g, b).h);
    histogram[family] += 1;
  }

  const paletteShare =
    (histogram.gray + palette.reduce((sum, hue) => sum + histogram[hue], 0)) /
    pixels;
  const accents = palette.filter(
    hue => histogram[hue] / pixels >= MIN_ACCENT_SHARE
  );
  const semanticShare = (histogram.red + histogram.green) / pixels;
  const otherShare =
    (histogram.orange + histogram.yellow + histogram.cyan) / pixels;
  const reasons = [];
  if (paletteShare < MIN_PALETTE_SHARE)
    reasons.push('Less than 90% grayscale, blue, purple or pink');
  if (accents.length > 1)
    reasons.push(`Multiple accent families: ${accents.join(', ')}`);
  if (otherShare >= MIN_ACCENT_SHARE)
    reasons.push('Visible orange, yellow or cyan accent');

  const dominantHue =
    Object.keys(histogram)
      .filter(
        hue => hue !== 'gray' && histogram[hue] / pixels >= MIN_ACCENT_SHARE
      )
      .sort((a, b) => histogram[b] - histogram[a])[0] ?? null;
  const sortedPalette = palette
    .map(hue => histogram[hue])
    .sort((a, b) => b - a);
  return {
    score: Math.max(
      0,
      paletteShare - (sortedPalette[1] + sortedPalette[2]) / pixels
    ),
    reason:
      reasons.join('. ') ||
      (semanticShare > 0
        ? 'Palette fits when red and green details are semantic'
        : 'Grayscale or a single scene accent'),
    paletteShare,
    accents,
    dominantHue,
    semanticShare,
    failures: reasons,
  };
}

/** Decode an image from a local path or encoded buffer. */
export async function scoreMedia(image, { background = '#000000' } = {}) {
  const sharp = requireFromWeb('sharp');
  const data = await sharp(image)
    .autoOrient()
    .toColourspace('srgb')
    .flatten({ background })
    .resize(SAMPLE_WIDTH, SAMPLE_WIDTH, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .raw()
    .toBuffer();
  return scoreMediaPixels(data);
}

/** A semantic flag describes intent. Hue and coverage always come from pixels. */
export function checkMediaPairing(entries) {
  const reasons = entries.flatMap(({ id, fit }) =>
    fit.failures.map(reason => `${id}: ${reason}`)
  );
  const accents = new Set(entries.flatMap(({ fit }) => fit.accents));
  if (accents.size > 1) {
    reasons.push(
      `Different scene accents in one set: ${[...accents].join(', ')}`
    );
  }
  for (const { id, fit, semantic = false } of entries) {
    if (fit.semanticShare > 0 && (!semantic || accents.size === 0)) {
      reasons.push(
        `${id}: red or green requires semantic intent and a scene accent`
      );
    }
  }
  return reasons;
}

/** Score each candidate once. Stable ordering preserves editorial order on ties. */
export async function rankMedia(candidates) {
  const scored = await Promise.all(
    candidates.map(async candidate => ({
      ...candidate,
      fit: await scoreMedia(candidate.image, {
        background: candidate.background,
      }),
    }))
  );
  return scored.sort((a, b) => b.fit.score - a.fit.score);
}

export function selectMedia(ranked, limit) {
  const selected = [];
  // A semantic detail may need its partner before it can enter the set.
  for (const candidate of ranked.filter(({ fit }) => fit.semanticShare === 0)) {
    if (selected.length === limit) break;
    if (checkMediaPairing([...selected, candidate]).length === 0)
      selected.push(candidate);
  }
  for (const candidate of ranked.filter(({ fit }) => fit.semanticShare > 0)) {
    if (selected.length === limit) break;
    if (checkMediaPairing([...selected, candidate]).length === 0)
      selected.push(candidate);
  }
  return ranked.filter(candidate => selected.includes(candidate));
}
