/**
 * Report-only screenshot colour lint. Promote only when the detector beats the
 * labelled eval baseline with zero false failures on approved screens. A later
 * PR must commit a shrink-only baseline of per-screen violations on main, block
 * only new violations, and file one Codex task to clear all baselined screens at
 * their token, component or Pen source. Touching a screen does not inherit its debt.
 */

import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  hexToOklch,
  hueDistance,
  rgbToOklch,
} from '../../scripts/lib/oklch.mjs';

const requireFromWeb = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const sharp = requireFromWeb('sharp');
const palette = JSON.parse(
  await readFile(
    new URL('../../apps/web/design/ziawi-color-sot.json', import.meta.url),
    'utf8'
  )
);
const accents = Object.entries(palette.accents.hex).map(([name, hex]) => ({
  name,
  ...hexToOklch(hex),
}));

// 0.04 clears the pack's near-neutral surfaces while retaining visible tinted light.
const minChroma = 0.04;
// Allow hue drift from shading and antialiasing around the exact pack anchors.
const hueTolerance = 18;
// Keep incidental detail in the measurements while limiting warning noise.
const materialShare = 0.005;
const maxChromaticShare = 0.25;
const maxRegionShare = 0.1;
const offPackBinSize = 15;

function classify(r, g, b) {
  const colour = rgbToOklch({ r: r / 255, g: g / 255, b: b / 255 });
  if (colour.c <= minChroma) return 0;
  let bucket = 0;
  let closest = hueTolerance;
  for (const [index, accent] of accents.entries()) {
    const distance = hueDistance(colour, accent);
    if (distance < closest) {
      closest = distance;
      bucket = index + 1;
    }
  }
  return bucket || accents.length + 1 + Math.floor(colour.h / offPackBinSize);
}

// Four-connected pixels of one hue family form a region. Mark on enqueue so each
// pixel enters the stack at most once. Measure actual area, including irregular fills.
function largestRegion(buckets, width) {
  const stack = new Uint32Array(buckets.length);
  let largest = 0;
  for (let start = 0; start < buckets.length; start++) {
    const bucket = buckets[start];
    if (!bucket) continue;
    let pending = 0;
    let area = 0;
    function visit(index) {
      if (buckets[index] === bucket) {
        buckets[index] = 0;
        stack[pending++] = index;
      }
    }
    visit(start);
    while (pending > 0) {
      const index = stack[--pending];
      area++;
      if (index % width > 0) visit(index - 1);
      if (index % width < width - 1) visit(index + 1);
      visit(index - width);
      visit(index + width);
    }
    largest = Math.max(largest, area);
  }
  return largest;
}

export async function measureScreenshot(input) {
  // Screenshots are normally opaque. Use the canonical dark canvas behind alpha
  // so hidden RGB values in a transparent PNG never count as painted pixels.
  const {
    data,
    info: { width, height },
  } = await sharp(input)
    .toColourspace('srgb')
    .flatten({ background: palette.elevations.dark.canvas })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = width * height;
  const buckets = new Uint8Array(pixels);
  const counts = new Uint32Array(accents.length + 1 + 360 / offPackBinSize);
  // RGB is 24 bits. Cache the conversion per image without growing an unbounded Map.
  const cache = new Uint8Array(1 << 24);
  for (let index = 0; index < pixels; index++) {
    const offset = index * 3;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const key = (r << 16) | (g << 8) | b;
    if (!cache[key]) cache[key] = classify(r, g, b) + 1;
    const bucket = cache[key] - 1;
    counts[bucket]++;
    buckets[index] = bucket;
  }

  const chromaticShare = 1 - counts[0] / pixels;
  const largestRegionShare =
    counts[0] === pixels ? 0 : largestRegion(buckets, width) / pixels;
  const accentHues = accents.flatMap(({ name }, index) =>
    counts[index + 1] ? [{ name, share: counts[index + 1] / pixels }] : []
  );
  const offPackHues = Array.from(counts.slice(accents.length + 1)).flatMap(
    (count, index) =>
      count
        ? [{ fromDegrees: index * offPackBinSize, share: count / pixels }]
        : []
  );
  const offPackShare = offPackHues.reduce((sum, { share }) => sum + share, 0);
  // A screenshot has no DOM section boundaries. Multiple material accents
  // across sections or hues in approved imagery may also trigger findings.
  const findings = [];
  if (chromaticShare > maxChromaticShare) findings.push('chromatic-coverage');
  if (largestRegionShare > maxRegionShare)
    findings.push('large-chromatic-fill');
  if (accentHues.filter(({ share }) => share >= materialShare).length > 1) {
    findings.push('multiple-material-accents');
  }
  if (offPackShare >= materialShare) findings.push('off-pack-hue');

  return {
    width,
    height,
    chromaticShare,
    distinctAccentHues: accentHues.length,
    accentHues,
    largestRegionShare,
    offPackHues,
    findings,
  };
}

async function report(directory) {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  const paths = entries
    .filter(entry => entry.isFile() && /\.png$/i.test(entry.name))
    .map(entry => relative(directory, join(entry.parentPath, entry.name)))
    .sort();
  const screens = [];
  const lines = ['### Screenshot colour lint (report only)', ''];
  const percent = share => (share * 100).toFixed(2) + '%';
  for (const file of paths) {
    const label = file.replace(/[^\w./ -]/g, '?');
    try {
      const metrics = await measureScreenshot(join(directory, file));
      screens.push({ file, ...metrics });
      const {
        chromaticShare,
        distinctAccentHues,
        largestRegionShare,
        offPackHues,
        findings,
      } = metrics;
      const offPack = offPackHues.map(
        ({ fromDegrees, share }) => `${fromDegrees}° (${percent(share)})`
      );
      lines.push(
        `- \`${label}\` | chromatic ${percent(chromaticShare)} | accents ${distinctAccentHues} | largest fill ${percent(largestRegionShare)} | off-pack bins ${offPack.join(', ') || 'none'} | ${findings.join(', ') || 'clear'}`
      );
    } catch (error) {
      screens.push({ file, error: error.message });
      lines.push(
        `- \`${label}\` | PNG could not be analysed (see colour-lint.json)`
      );
    }
  }
  if (paths.length === 0) lines.push('No PNG captures found.');
  await writeFile(
    join(directory, 'colour-lint.json'),
    JSON.stringify(
      { schema: 'pr-screenshot-colour-lint/v1', screens },
      null,
      2
    ) + '\n'
  );
  const summary = lines.join('\n') + '\n';
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  else process.stdout.write(summary);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await report(process.env.PR_VISUAL_OUT ?? 'pr-visual-artifacts');
}
