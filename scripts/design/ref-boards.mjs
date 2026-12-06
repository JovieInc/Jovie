import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const requireFromWeb = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const sharp = requireFromWeb('sharp');
const { z } = requireFromWeb('zod');

const unique = items => new Set(items).size === items.length;
const figmaIds = z.array(z.string().regex(/^\d+:\d+$/)).refine(unique);
const screenshot = z.string().regex(/^[a-z0-9-]+\.png$/);
const publicUrl = z
  .string()
  .url()
  .refine(value => {
    const url = URL.parse(value);
    return url?.protocol === 'https:' && !url.username && !url.password;
  });
const penPattern = z
  .string()
  .min(1)
  .refine(value => {
    try {
      new RegExp(value, 'iu');
      return true;
    } catch {
      return false;
    }
  }, 'Invalid Pen frame regex');

const board = z
  .object({
    id: z.enum([
      'app-shell',
      'right-rail',
      'media-player',
      'data-grid',
      'chips-badges',
      'hero-marketing',
    ]),
    label: z.string().trim().min(1),
    penPattern,
    figmaNodes: figmaIds,
    figmaPages: figmaIds,
    catalog: z.array(screenshot).min(1).refine(unique),
    refs: z.array(publicUrl).min(3).max(5).refine(unique),
  })
  .strict()
  .refine(entry => entry.figmaNodes.length + entry.figmaPages.length > 0, {
    message: 'Each board needs a Figma node or discovery page',
  });

export const boardSpec = z
  .object({
    schema: z.literal('jovie.ref-board-spec/v1'),
    figmaFile: z.string().regex(/^[a-zA-Z0-9]+$/),
    boards: z
      .array(board)
      .length(6)
      .refine(boards => unique(boards.map(({ id }) => id))),
  })
  .strict();

const sources = [
  ['pen', 'Pen'],
  ['figma', 'Figma'],
  ['code', 'Code'],
  ['refs', 'Refs'],
];
const width = 400;
const imageHeight = 240;
const rowHeight = 285;
const gutter = 24;
const header = 108;

async function caption(text, left, top, size) {
  const escaped = text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const input = await sharp({
    text: {
      text: `<span foreground="#ffffff">${escaped}</span>`,
      font: `sans ${size}`,
      width,
      height: 34,
      rgba: true,
    },
  })
    .png()
    .toBuffer();
  return { input, left, top };
}

async function renderBoard(entry, images, output) {
  const layers = [await caption(entry.label, gutter, gutter, 24)];
  let rows = 1;
  for (const [index, [source, label]] of sources.entries()) {
    const left = gutter + index * (width + gutter);
    const column = images.filter(image => image.source === source);
    layers.push(await caption(label, left, 65, 16));
    rows = Math.max(rows, column.length);
    if (column.length === 0) {
      layers.push(await caption('No images supplied', left, header, 12));
      continue;
    }
    for (const [row, image] of column.entries()) {
      const top = header + row * rowHeight;
      const input = await sharp(join(output, image.file))
        .resize(width, imageHeight, {
          fit: 'contain',
          background: '#222222',
        })
        .png()
        .toBuffer();
      layers.push({ input, left, top });
      layers.push(await caption(image.label, left, top + imageHeight + 6, 12));
    }
  }
  const file = `${entry.id}.png`;
  await sharp({
    create: {
      width: gutter + sources.length * (width + gutter),
      height: header + rows * rowHeight,
      channels: 3,
      background: '#171717',
    },
  })
    .composite(layers)
    .png()
    .toFile(join(output, file));
  return { id: entry.id, label: entry.label, file, images };
}

const specPath = new URL(
  '../../canon/design-refs/boards.json',
  import.meta.url
);
const catalogPath = fileURLToPath(
  new URL('../../apps/web/screenshot-catalog/current/', import.meta.url)
);

export async function buildCatalogBoards(output, catalog = catalogPath) {
  const spec = boardSpec.parse(JSON.parse(await readFile(specPath, 'utf8')));
  // Use a fresh destination so stale images cannot be packaged with a new run.
  await mkdir(output);
  const boards = [];
  for (const entry of spec.boards) {
    const imageDir = `images/${entry.id}`;
    await mkdir(join(output, imageDir), { recursive: true });
    const images = [];
    for (const screenshot of entry.catalog) {
      const file = `${imageDir}/${screenshot}`;
      await copyFile(join(catalog, screenshot), join(output, file));
      images.push({
        source: 'code',
        origin: `apps/web/screenshot-catalog/current/${screenshot}`,
        file,
        label: screenshot.slice(0, -4),
      });
    }
    boards.push(await renderBoard(entry, images, output));
  }
  const manifest = { schema: 'jovie.ref-boards/v1', boards };
  await writeFile(
    join(output, 'ref-boards.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  return manifest;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv.length !== 3) {
    throw new Error(
      'Usage: node scripts/design/ref-boards.mjs <new-output-directory>'
    );
  }
  await buildCatalogBoards(process.argv[2]);
}
