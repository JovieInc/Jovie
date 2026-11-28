#!/usr/bin/env node
// api-budget: figma-image-exports 10/hr - one batched export per selected homepage CI run, before shared-client retries
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  createFigmaClient,
  figmaImageExportUrl,
} from '../../packages/api-client/figma.ts';
import { loadBindings, matchesAny } from '../design/pen-bindings-lib.mjs';
import { compareSection, formatReport } from './pen-diff-lib.mjs';
import { decodePng, encodePng } from './pen-still-diff-lib.mjs';

const root = resolve(import.meta.dirname, '../..');
const figmaDocument = '9EtbM0FIxqViEJkLJy10qD';
const frames = [
  { viewport: 1440, nodeId: '129:502' },
  { viewport: 390, nodeId: '129:569' },
];
const thresholds = { ssimMin: 0.82, boxAspectTolerance: 0.1 };

export function selectsHomepage(paths, sources, ignored) {
  return paths.some(
    path =>
      path === 'docs/design-system/pen-bindings.json' ||
      path === '.github/workflows/source-validation.yml' ||
      /^scripts\/invariants\/(figma-diff|pen-diff-lib|pen-still-diff-lib)[.-]/.test(
        path
      ) ||
      (matchesAny(path, sources) && !matchesAny(path, ignored))
  );
}

export async function exportFrames(request, download, out) {
  const url = figmaImageExportUrl(
    figmaDocument,
    frames.map(frame => frame.nodeId)
  );
  const response = await request({ url });
  if (response.status !== 200) {
    throw new Error(`Figma image export returned HTTP ${response.status}`);
  }
  const { images } = response.json();
  await mkdir(out, { recursive: true });
  for (const { viewport, nodeId } of frames) {
    const image = images?.[nodeId];
    if (typeof image !== 'string' || URL.parse(image)?.protocol !== 'https:') {
      throw new Error(`No HTTPS Figma export for frame ${nodeId}`);
    }
    // Signed image URLs require no Figma credentials and must not enter logs.
    let bytes;
    try {
      const png = await download(image, {
        signal: AbortSignal.timeout(20_000),
      });
      if (!png.ok) throw new Error();
      bytes = Buffer.from(await png.arrayBuffer());
    } catch {
      throw new Error(`Figma PNG download failed for frame ${nodeId}`);
    }
    decodePng(bytes);
    await writeFile(join(out, `${viewport}-figma.png`), bytes);
  }
}

export async function compareHomepage({ capture, references, out }) {
  await mkdir(out, { recursive: true });
  const results = [];
  for (const { viewport, nodeId } of frames) {
    const reference = await readFile(join(references, `${viewport}-figma.png`));
    const render = await capture(viewport);
    const { diff, pass, ssim, box } = compareSection(
      {
        still: decodePng(reference),
        render: decodePng(render),
        box: undefined,
      },
      thresholds
    );
    const diffPath = join(out, `${viewport}-diff.png`);
    await writeFile(join(out, `${viewport}-figma.png`), reference);
    await writeFile(join(out, `${viewport}-render.png`), render);
    await writeFile(diffPath, encodePng(diff));
    results.push({
      route: '/',
      viewport,
      section: `homepage (Figma ${nodeId})`,
      pass,
      ssim,
      ssimMin: thresholds.ssimMin,
      box,
      boxMax: thresholds.boxAspectTolerance,
      diffPath,
    });
  }
  const ok = results.every(result => result.pass);
  await writeFile(
    join(out, 'receipt.json'),
    `${JSON.stringify({ ok, results }, null, 2)}\n`
  );
  console.log(formatReport(results, []));
  return ok;
}

async function main() {
  const { values } = parseArgs({
    options: {
      'scope-only': { type: 'boolean' },
      'changed-files': { type: 'string' },
      'export-only': { type: 'boolean' },
      'base-url': { type: 'string' },
      references: { type: 'string' },
      out: { type: 'string', default: 'figma-diff-out' },
    },
  });
  if (values['scope-only']) {
    const paths = (await readFile(values['changed-files'], 'utf8')).split('\n');
    const { ignoreSourceGlobs } = JSON.parse(
      await readFile(join(import.meta.dirname, 'pen-diff.config.json'), 'utf8')
    );
    console.log(
      selectsHomepage(
        paths,
        loadBindings(root).routes['/'].sources,
        ignoreSourceGlobs
      )
    );
    return;
  }
  if (values['export-only']) {
    const token = process.env.FIGMA_ACCESS_TOKEN;
    if (!token)
      throw new Error('FIGMA_ACCESS_TOKEN is required for Figma image export');
    await exportFrames(createFigmaClient(token).request, fetch, values.out);
    return;
  }
  if (!values['base-url'] || !values.references) {
    throw new Error('Figma Diff requires --base-url and --references');
  }
  const require = createRequire(join(root, 'apps/web/package.json'));
  const { chromium } = require('@playwright/test');
  const browser = await chromium.launch();
  try {
    const ok = await compareHomepage({
      references: values.references,
      out: values.out,
      capture: async width => {
        const page = await browser.newPage({
          viewport: { width, height: 900 },
        });
        try {
          const response = await page.goto(
            new URL('/', values['base-url']).href,
            {
              waitUntil: 'networkidle',
            }
          );
          if (!response?.ok())
            throw new Error(
              'Homepage capture did not return a successful response'
            );
          return await page.screenshot({
            fullPage: true,
            animations: 'disabled',
          });
        } finally {
          await page.close();
        }
      },
    });
    if (!ok) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = error.exitCode ?? 1;
  });
}
