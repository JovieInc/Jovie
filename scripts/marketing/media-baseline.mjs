import { readdir, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzePixels,
  SAMPLE_WIDTH,
} from '../invariants/art-direction/images.mjs';

const webRoot = fileURLToPath(new URL('../../apps/web/', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const requireFromWeb = createRequire(join(webRoot, 'package.json'));
const imageExtensions = new Set(['.avif', '.jpeg', '.jpg', '.png', '.webp']);

async function listImages(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const images = await Promise.all(
    entries.map(entry => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return listImages(path);
      return entry.isFile() && imageExtensions.has(extname(path).toLowerCase())
        ? [path]
        : [];
    })
  );
  return images.flat().sort();
}

async function baselineInputs() {
  const manifest = JSON.parse(
    await readFile(
      join(webRoot, 'lib/screenshots/product-shots.manifest.json'),
      'utf8'
    )
  );
  const publicRoot = join(webRoot, 'public');
  return [
    ...Object.keys(manifest.shots)
      .sort()
      .map(id => ({
        file: join(publicRoot, 'product-shots', `${id}.avif`),
        kind: 'Product shot',
      })),
    ...(await listImages(join(publicRoot, 'assets/generated'))).map(file => ({
      file,
      kind: 'Generated plate',
    })),
    ...(await listImages(join(publicRoot, 'og'))).map(file => ({
      file,
      kind: 'Open Graph',
    })),
  ];
}

export async function measureImage(file) {
  const sharp = requireFromWeb('sharp');
  const image = sharp(file);
  const {
    autoOrient: { width, height },
  } = await image.metadata();
  const { data, info } = await image
    .autoOrient()
    .resize({ width: SAMPLE_WIDTH, height: SAMPLE_WIDTH, fit: 'inside' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { secondaryMass, chromatic, residual } = analyzePixels(
    data,
    info.width,
    info.height
  );

  return {
    width,
    height,
    editorialRatio: width * 5 === height * 12,
    chromaticShare: chromatic / (info.width * info.height),
    secondaryHueShare: secondaryMass,
    lumaResidual: residual,
  };
}

function markdown(rows) {
  const percent = value => `${(value * 100).toFixed(1)}%`;
  return [
    '# Marketing media baseline',
    '',
    'Regenerate from the repository root with `pnpm --silent media:baseline --markdown`.',
    '',
    'The inventory covers manifest-listed product shots (one AVIF per capture),',
    'generated plates, and static Open Graph images. The 2.40:1 column measures',
    'editorial eligibility by dimensions alone. Product captures and Open Graph',
    'images can have different slot requirements.',
    '',
    'Chroma and luma measurements reuse the art-direction image analyzer.',
    'Secondary hue is the largest nonadjacent hue bin as a share of chromatic',
    'pixels. Luma residual measures local texture on a sample up to 96 × 96.',
    'The report records observations for the quality gate in JOV-16603.',
    '',
    `Editorial ratio matches: ${rows.filter(row => row.editorialRatio).length} of ${rows.length} assets.`,
    '',
    '| Asset | Kind | Dimensions | 2.40:1 | Chromatic pixels | Secondary hue | Luma residual |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      row =>
        `| \`${row.file}\` | ${row.kind} | ${row.width} × ${row.height} | ${row.editorialRatio ? 'Yes' : 'No'} | ${percent(row.chromaticShare)} | ${percent(row.secondaryHueShare)} | ${row.lumaResidual.toFixed(2)} |`
    ),
    '',
  ].join('\n');
}

async function main(args) {
  const [input] = args.filter(arg => arg !== '--markdown');
  const useMarkdown = args.includes('--markdown');
  if (
    args.length > Number(Boolean(input)) + Number(useMarkdown) ||
    input?.startsWith('-')
  ) {
    throw new Error(
      'Usage: pnpm media:baseline [file or directory] [--markdown]'
    );
  }

  let inputs;
  if (input) {
    const files = (await stat(input)).isDirectory()
      ? await listImages(input)
      : [input];
    inputs = files.map(file => ({ file, kind: 'Custom' }));
  } else {
    inputs = await baselineInputs();
  }
  if (!inputs.length) throw new Error('No images found');

  const rows = [];
  for (const { file, kind } of inputs) {
    try {
      rows.push({
        file: relative(repoRoot, file),
        kind,
        ...(await measureImage(file)),
      });
    } catch (error) {
      throw new Error(`Could not measure ${file}: ${error.message}`, {
        cause: error,
      });
    }
  }
  process.stdout.write(
    useMarkdown ? markdown(rows) : `${JSON.stringify(rows, null, 2)}\n`
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
