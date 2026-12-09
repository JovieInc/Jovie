#!/usr/bin/env node
import { mkdir, mkdtemp, readdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import {
  analyzePixels,
  ORANGE_PIXEL_MASS,
  SAMPLE_WIDTH,
  SECONDARY_HUE_MASS,
} from '../invariants/art-direction/images.mjs';
import {
  MARKETING_IMAGE_ROOTS,
  REPO_ROOT,
} from '../invariants/art-direction/paths.mjs';

const requireFromWeb = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const FORMATS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);
const BASELINE_ROOTS = [
  ...MARKETING_IMAGE_ROOTS,
  'apps/web/public/images/hero',
  'apps/web/public/product-screenshots',
  'apps/web/public/product-shots',
  'apps/web/public/og',
];

/** @param {number} width @param {number} height @param {boolean} wide */
export function checkAspect(width, height, wide) {
  const [horizontal, vertical] = wide ? [2, 1] : [12, 5];
  return {
    passed: width * vertical === height * horizontal,
    target: wide ? '2:1' : '2.40:1',
    relativeError:
      Math.abs(width * vertical - height * horizontal) / (height * horizontal),
  };
}

/** @param {string} file @param {boolean} wide */
export async function scoreMedia(file, wide = false, baseline = false) {
  const sharp = requireFromWeb('sharp');
  const image = sharp(file, { failOn: 'warning' });
  const {
    autoOrient: { width, height },
    pages,
  } = await image.metadata();
  if (pages > 1) throw new Error('Only still images are supported');
  const aspect = checkAspect(width, height, wide);
  /** @type {{ passed: boolean, secondaryMass: number, orangeMass: number } | null} */
  let chroma = null;
  if (aspect.passed || baseline) {
    const { data, info } = await image
      .autoOrient()
      .resize({ width: SAMPLE_WIDTH })
      .toColourspace('srgb')
      .flatten({ background: '#000' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { secondaryMass, orangeMass } = analyzePixels(
      data,
      info.width,
      info.height
    );
    chroma = {
      passed:
        secondaryMass < SECONDARY_HUE_MASS && orangeMass < ORANGE_PIXEL_MASS,
      secondaryMass,
      orangeMass,
    };
  }
  return {
    width,
    height,
    aspect,
    chroma,
    passed: aspect.passed && chroma?.passed === true,
  };
}

/** @param {string} directory */
async function listImages(directory) {
  /** @type {string[]} */
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listImages(path)));
    if (!FORMATS.has(extname(path).toLowerCase())) continue;
    if (
      entry.isFile() ||
      (entry.isSymbolicLink() && (await stat(path)).isFile())
    )
      files.push(path);
  }
  return files.sort();
}

const percent = value => `${(value * 100).toFixed(2)}%`;

/** @typedef {Awaited<ReturnType<typeof scoreMedia>> & { asset: string }} Score */

/** @param {Score} score */
function mediaReport({ width, height, aspect, chroma, passed }) {
  return [
    '# Marketing media score',
    '',
    `**${passed ? 'Pass' : 'Fail'}** · ${width} × ${height}`,
    '',
    `- Aspect ${aspect.passed ? 'pass' : 'fail'} · target ${aspect.target} · ${percent(aspect.relativeError)} deviation`,
    chroma
      ? `- Chroma ${chroma.passed ? 'pass' : 'fail'} · secondary hue ${percent(chroma.secondaryMass)} · orange pixels ${percent(chroma.orangeMass)}`
      : '- Chroma skipped after aspect failure',
    '',
  ].join('\n');
}

/** @param {Score[]} scores */
function baselineReport(scores) {
  const framingPasses = scores.filter(score => score.aspect.passed).length;
  const chromaPasses = scores.filter(score => score.chroma?.passed).length;
  const failed = scores.filter(score => !score.aspect.passed);
  const worst = failed
    .sort((a, b) => b.aspect.relativeError - a.aspect.relativeError)
    .slice(0, 5);
  const row = score =>
    `| ${score.asset} | ${score.width} × ${score.height} | ${percent(score.aspect.relativeError)} | ${score.chroma.passed ? 'Pass' : 'Fail'} | ${percent(score.chroma.secondaryMass)} | ${percent(score.chroma.orangeMass)} |`;
  const columns = [
    '| Asset | Size | Aspect deviation | Chroma | Secondary hue | Orange pixels |',
    '| --- | ---: | ---: | --- | ---: | ---: |',
  ];
  return [
    '# Marketing media baseline',
    '',
    `**${framingPasses} of ${scores.length}** checked-in assets match the exact editorial aspect. **${chromaPasses} of ${scores.length}** pass chroma.`,
    '',
    'The benchmark compares checked-in mood plates, hero images, product shots, product screenshot aliases and static OG images against a common 2.40:1 source-framing target. Existing placements may use different framing. Runtime-generated images are outside this inventory. The baseline measures chroma for every asset so future runs can compare both checks.',
    '',
    'Use `pnpm media:score <file|dir>` to check PNG, JPEG, WebP or AVIF stills. Use `--wide` when the slot calls for exact 2:1. The command writes JSON and Markdown reports to a temporary directory or the directory supplied with `--out`. It skips chroma after a framing failure and exits 1 if any asset fails a check. An input or processing error exits 2.',
    '',
    'Regenerate with `pnpm --silent media:score --baseline > docs/marketing/MEDIA_QUALITY_BASELINE.md`.',
    '',
    '## Worst five by aspect deviation',
    '',
    ...columns,
    ...worst.map(row),
    '',
    '## Inventory',
    '',
    ...columns,
    ...scores.map(row),
    '',
  ].join('\n');
}

/** @param {string[]} args */
async function main(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      baseline: { type: 'boolean' },
      wide: { type: 'boolean' },
      out: { type: 'string' },
    },
  });
  const [input] = positionals;
  const wide = values.wide ?? false;
  const baseline = values.baseline ?? false;
  if (
    baseline
      ? positionals.length || wide || values.out
      : positionals.length !== 1
  ) {
    throw new Error(
      'Usage: pnpm media:score <file|dir> [--wide] [--out DIR] or pnpm media:score --baseline'
    );
  }
  const root = baseline ? REPO_ROOT : resolve(input);
  const directory = baseline || (await stat(root)).isDirectory();
  const files = baseline
    ? (
        await Promise.all(
          BASELINE_ROOTS.map(path => listImages(join(root, path)))
        )
      )
        .flat()
        .sort()
    : directory
      ? await listImages(root)
      : [root];
  if (!files.length) throw new Error('No supported still images found');

  const out = baseline
    ? null
    : (values.out ?? (await mkdtemp(join(tmpdir(), 'jovie-media-score-'))));
  if (out) console.log(`Media score reports in ${resolve(out)}`);
  /** @type {Score[]} */
  const scores = [];
  for (const file of files) {
    if (!FORMATS.has(extname(file).toLowerCase()))
      throw new Error(`Unsupported image: ${file}`);
    const asset = directory ? relative(root, file) : basename(file);
    const metrics = await scoreMedia(file, wide, baseline).catch(cause => {
      throw new Error(`Could not score ${asset}: ${cause.message}`, { cause });
    });
    const score = { asset, ...metrics };
    scores.push(score);
    if (!out) continue;
    const destination = join(out, asset);
    await mkdir(resolve(destination, '..'), { recursive: true });
    await Promise.all([
      writeFile(`${destination}.json`, `${JSON.stringify(score, null, 2)}\n`),
      writeFile(`${destination}.md`, mediaReport(score)),
    ]);
  }
  if (baseline) process.stdout.write(baselineReport(scores));
  else if (scores.some(score => !score.passed)) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
