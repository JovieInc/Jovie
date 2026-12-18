// @queue-drift-baseline {"baseline":"scripts/invariants/art-direction/product-shots.baseline.json","semantic":"exact-match","reason":"Not migrated: id-set ratchet (art-direction/ratchet.mjs); resolved ids must be deleted in the same tree. Can fail a combined head."}
/**
 * Product-shot media checks (docs/marketing/IMAGERY.md, media standard C1,
 * C2, C3, C4, C5). Reads `product-shots.manifest.json`, the rendered webp
 * files and the capture facts `shots:render` records per shot.
 *
 *   resolution       capture DPR >= 2 (>= 3 for home-hero-*), and the image is
 *                    never wider than displayWidth in CSS px (no resample)
 *   aspect           an id ending -<w>x<h> (2x1, 2_4x1, 16x9, 9x16, 4x5, 1x1)
 *                    is within 0.5% of that ratio; ids containing "phone" are
 *                    exempt (the frame sets their ratio)
 *   text-size        smallest captured text >= 11 CSS px
 *   truncation       no truncated text inside the crop
 *   empty-art        no artwork slot shows a placeholder, broken image or a
 *                    uniform square (capture DOM facts, then pixel stddev < 3)
 *   edge-uniformity  each crop edge is flat: luma stddev <= 6 over a 4 device
 *                    px strip and no glyph-sized step (> 40 luma and back
 *                    within 8px) along it
 *
 * Existing violations live in product-shots.baseline.json, shrink-only
 * (ratchet.mjs): the baseline can only lose ids, and a new id fails. Shots
 * rendered before capture facts existed carry no facts; they are listed as
 * shadow notes until re-rendered, never silently passed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { REPO_ROOT } from './paths.mjs';
import { ancestorJson, evaluateRatchet } from './ratchet.mjs';

const requireFromWeb = createRequire(
  new URL('../../../apps/web/package.json', import.meta.url)
);

export const SHOTS_BASELINE =
  'scripts/invariants/art-direction/product-shots.baseline.json';
const MANIFEST = 'apps/web/lib/screenshots/product-shots.manifest.json';
const SPECS = 'apps/web/lib/screenshots/product-shots.ts';
const PUBLIC_DIR = 'apps/web/public/product-shots';

export const MIN_DPR = 2;
export const HERO_DPR = 3;
export const MIN_TEXT_PX = 11;
export const ASPECT_TOLERANCE = 0.005;
export const EDGE_STRIP_PX = 4;
export const EDGE_STDDEV_MAX = 6;
export const GLYPH_STEP_LUMA = 40;
export const GLYPH_RUN_PX = 8;
const ALLOWED_RATIOS = new Map([
  ['2x1', 2],
  ['2_4x1', 2.4],
  ['16x9', 16 / 9],
  ['9x16', 9 / 16],
  ['4x5', 4 / 5],
  ['1x1', 1],
]);

/** id -> displayWidth, read from the spec source (base and `--mobile`). */
export function parseDisplayWidths(source) {
  const widths = new Map();
  const starts = [...source.matchAll(/^\s{4}id: '([^']+)',/gm)];
  starts.forEach((match, index) => {
    const end = starts[index + 1]?.index ?? source.length;
    const block = source.slice(match.index, end);
    const all = [...block.matchAll(/displayWidth: (\d+)/g)].map(m =>
      Number(m[1])
    );
    if (all[0] !== undefined) widths.set(match[1], all[0]);
    if (all[1] !== undefined) widths.set(`${match[1]}--mobile`, all[1]);
  });
  return widths;
}

export function ratioFromId(id) {
  const match = /-(\d+(?:_\d+)?x\d+)(?:--mobile)?$/.exec(id);
  if (!match) return null;
  return { key: match[1], ratio: ALLOWED_RATIOS.get(match[1]) ?? null };
}

/** Violations that need only manifest numbers. */
export function entryViolations(id, entry, displayWidth) {
  const ids = [];
  const capture = entry.capture;
  const dpr = capture?.dpr ?? MIN_DPR;
  const heroMin = id.startsWith('home-hero-') ? HERO_DPR : MIN_DPR;
  if (dpr < heroMin) ids.push(`resolution:${id}`);
  else if (displayWidth !== undefined && entry.width / dpr > displayWidth) {
    ids.push(`resolution:${id}`);
  }
  const named = ratioFromId(id);
  if (named && !id.includes('phone')) {
    const actual = entry.width / entry.height;
    if (
      named.ratio === null ||
      Math.abs(actual - named.ratio) / named.ratio > ASPECT_TOLERANCE
    ) {
      ids.push(`aspect:${id}`);
    }
  }
  if (capture) {
    if (capture.minTextPx !== null && capture.minTextPx < MIN_TEXT_PX) {
      ids.push(`text-size:${id}`);
    }
    if ((capture.truncated ?? []).length > 0) ids.push(`truncation:${id}`);
    if ((capture.emptyArt ?? []).length > 0) ids.push(`empty-art:${id}`);
  }
  return ids;
}

/**
 * Edge flatness from raw pixels (channels interleaved, alpha ignored).
 * Returns the sides that fail.
 */
export function edgeViolations(data, width, height, channels) {
  const strip = Math.min(
    EDGE_STRIP_PX,
    Math.floor(Math.min(width, height) / 2)
  );
  const luma = (x, y) => {
    const i = (y * width + x) * channels;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };
  const sides = {
    top: { length: width, at: (p, d) => luma(p, d) },
    bottom: { length: width, at: (p, d) => luma(p, height - 1 - d) },
    left: { length: height, at: (p, d) => luma(d, p) },
    right: { length: height, at: (p, d) => luma(width - 1 - d, p) },
  };
  const failing = [];
  for (const [side, { length, at }] of Object.entries(sides)) {
    const lines = [];
    let sum = 0;
    let sumSq = 0;
    for (let p = 0; p < length; p += 1) {
      let mean = 0;
      for (let d = 0; d < strip; d += 1) {
        const value = at(p, d);
        sum += value;
        sumSq += value * value;
        mean += value;
      }
      lines.push(mean / strip);
    }
    const count = length * strip;
    const variance = Math.max(0, sumSq / count - (sum / count) ** 2);
    let glyph = false;
    for (let p = 1; p < length && !glyph; p += 1) {
      const step = lines[p] - lines[p - 1];
      if (Math.abs(step) <= GLYPH_STEP_LUMA) continue;
      for (let q = p + 1; q < Math.min(length, p + GLYPH_RUN_PX); q += 1) {
        const back = lines[q] - lines[q - 1];
        if (
          Math.abs(back) > GLYPH_STEP_LUMA &&
          Math.sign(back) !== Math.sign(step)
        ) {
          glyph = true;
          break;
        }
      }
    }
    if (Math.sqrt(variance) > EDGE_STDDEV_MAX || glyph) failing.push(side);
  }
  return failing;
}

export const ART_UNIFORM_STDDEV_MAX = 3;

/**
 * Pixel fallback for empty album art: a slot whose luma barely varies is a
 * blank or uniform square. Real artwork, even a dark one, has texture.
 * `slot` is in CSS px relative to the crop; `dpr` maps it to pixels.
 */
export function uniformArtSlots(data, width, height, channels, slots, dpr) {
  const bad = [];
  for (const slot of slots) {
    const x0 = Math.max(0, Math.round(slot.x * dpr));
    const y0 = Math.max(0, Math.round(slot.y * dpr));
    const x1 = Math.min(width, Math.round((slot.x + slot.w) * dpr));
    const y1 = Math.min(height, Math.round((slot.y + slot.h) * dpr));
    let n = 0;
    let sum = 0;
    let sumSq = 0;
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * width + x) * channels;
        const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        n += 1;
        sum += l;
        sumSq += l * l;
      }
    }
    if (n === 0) continue;
    const variance = Math.max(0, sumSq / n - (sum / n) ** 2);
    if (Math.sqrt(variance) < ART_UNIFORM_STDDEV_MAX) bad.push(slot);
  }
  return bad;
}

export async function scanShots(repoRoot = REPO_ROOT) {
  const sharp = requireFromWeb('sharp');
  const manifest = JSON.parse(readFileSync(join(repoRoot, MANIFEST), 'utf8'));
  const widths = parseDisplayWidths(
    readFileSync(join(repoRoot, SPECS), 'utf8')
  );
  const ids = [];
  const shadow = [];
  for (const [id, entry] of Object.entries(manifest.shots)) {
    ids.push(...entryViolations(id, entry, widths.get(id)));
    if (!entry.capture) {
      shadow.push(
        `${id}: no capture facts (dpr, text size, truncation); re-render with shots:render`
      );
    }
    const file = join(repoRoot, PUBLIC_DIR, `${id}.webp`);
    if (!existsSync(file)) {
      ids.push(`missing-file:${id}`);
      continue;
    }
    const { data, info } = await sharp(file)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (const side of edgeViolations(
      data,
      info.width,
      info.height,
      info.channels
    )) {
      ids.push(`edge-uniformity:${side}:${id}`);
    }
    const slots = entry.capture?.artSlots ?? [];
    if (
      uniformArtSlots(
        data,
        info.width,
        info.height,
        info.channels,
        slots,
        entry.capture?.dpr ?? MIN_DPR
      ).length > 0
    ) {
      ids.push(`empty-art:${id}`);
    }
  }
  ids.sort();
  return { ids, shadow };
}

export async function check(repoRoot = REPO_ROOT, recordedIds) {
  const { ids, shadow } = await scanShots(repoRoot);
  const recorded =
    recordedIds ??
    JSON.parse(readFileSync(join(repoRoot, SHOTS_BASELINE), 'utf8')).ids;
  const failures = [];
  const ancestor = ancestorJson(repoRoot, SHOTS_BASELINE);
  if (!ancestor.ok) failures.push(ancestor.error);
  else {
    failures.push(
      ...evaluateRatchet({
        current: ids,
        recorded,
        ancestor: ancestor.ancestor?.ids ?? null,
      })
    );
  }
  return { failures, shadow, ids };
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href
) {
  if (process.argv.includes('--inventory')) {
    const { ids } = await scanShots(REPO_ROOT);
    process.stdout.write(
      `${JSON.stringify({ schema: 'jovie.art-direction-product-shots/v1', ids }, null, 2)}\n`
    );
    process.exit(0);
  }
  const { failures, shadow } = await check(REPO_ROOT).catch(error => ({
    failures: [String(error)],
    shadow: [],
  }));
  {
    for (const note of shadow) process.stdout.write(`${note}\n`);
    if (failures.length > 0) {
      process.stderr.write(`${failures.join('\n')}\n`);
      process.exitCode = 1;
    } else process.stdout.write('product-shots: ok\n');
  }
}
