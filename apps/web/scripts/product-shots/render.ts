/**
 * Renders product shots declared in `lib/screenshots/product-shots.ts`.
 *
 *   pnpm --filter @jovie/web shots:render [--base-url URL] [--only id[,id]] [--stale]
 *
 * Needs a running server with the demo routes (`dev:local:playwright`, or the
 * screenshot workflow's production build). For each shot it opens the demo
 * route at the scenario viewport and 2x DPR in dark mode with reduced motion,
 * crops to the declared element plus padding, then encodes AVIF and WebP at the
 * capture's native pixels (crop x DPR, never resampled) into `public/product-shots/` and records the source hash
 * in `product-shots.manifest.json`. `--stale` renders only shots whose source
 * or spec hash no longer matches the manifest.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import sharp from 'sharp';
import { syntheticBrowser } from '../../../../scripts/lib/synthetic-browser.cjs';
import {
  PRODUCT_SHOTS,
  type ProductShotSpec,
} from '../../lib/screenshots/product-shots';
import { SCREENSHOT_VIEWPORTS } from '../../lib/screenshots/registry';
import { assertNoDevChrome, readCaptureFacts } from './capture-facts';
import {
  assertNativeCapture,
  expandVariants,
  fitClipToDisplayWidth,
  oversizedFormats,
  type PageBox,
  parseRenderArgs,
  type ShotManifestEntry,
  selectShots,
  shotDpr,
  unionClip,
} from './plan';
import { hashShotSources, hashShotSpec } from './source-hash.mjs';

const WEB_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const REPO_ROOT = path.resolve(WEB_ROOT, '../..');
const OUT_DIR = path.join(WEB_ROOT, 'public/product-shots');
const MANIFEST_PATH = path.join(
  WEB_ROOT,
  'lib/screenshots/product-shots.manifest.json'
);
type ManifestEntry = ShotManifestEntry;

interface Manifest {
  schema: 'jovie.product-shots/v1';
  shots: Record<string, ManifestEntry>;
}

function readManifest(): Manifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;
}

export async function cropBox(page: Page, spec: ProductShotSpec) {
  const targets = spec.crop.map(selector => ({
    selector,
    target: page.locator(selector).first(),
  }));
  // App-shell surfaces scroll inside their own panel, so a full-page capture
  // cannot reach below that panel's fold. Scroll first, measure after: a later
  // scroll would move a box that was already read.
  for (const { target } of targets) {
    await target.waitFor({ state: 'visible', timeout: 30_000 });
    await target.scrollIntoViewIfNeeded();
  }
  const boxes: PageBox[] = [];
  for (const { selector, target } of targets) {
    const box = await target.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left + scrollX,
        top: rect.top + scrollY,
        right: rect.right + scrollX,
        bottom: rect.bottom + scrollY,
      };
    });
    if (box.right - box.left < 1 || box.bottom - box.top < 1) {
      throw new Error(`${spec.id}: crop target ${selector} has no box`);
    }
    boxes.push(box);
  }
  const pageSize = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  const clip = unionClip(boxes, pageSize, spec.padding ?? 0, spec.maxHeight);
  return fitClipToDisplayWidth(clip, spec.displayWidth);
}

/**
 * `page.evaluate` has no timeout, and `decode()` never settles for a lazy
 * image that stays off screen or an image whose request never ends. Load lazy
 * images now, and fail the shot if anything is still pending at the limit.
 */
async function waitForFontsAndImages(
  page: Page,
  shotId: string,
  timeoutMs = 60_000
) {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `${shotId}: fonts or images still loading after ${timeoutMs}ms`
          )
        ),
      timeoutMs
    );
  });
  const ready = page.evaluate(async () => {
    for (const image of document.images) image.loading = 'eager';
    await document.fonts.ready;
    await Promise.all(
      [...document.images].map(image =>
        image.complete ? undefined : image.decode().catch(() => undefined)
      )
    );
  });
  try {
    await Promise.race([ready, limit]);
  } finally {
    clearTimeout(timer);
  }
}

export async function renderShot(
  page: Page,
  baseUrl: string,
  spec: ProductShotSpec,
  paths: Readonly<{
    outDir?: string;
    repoRoot?: string;
    readyTimeoutMs?: number;
  }> = {}
) {
  const outDir = paths.outDir ?? OUT_DIR;
  const repoRoot = paths.repoRoot ?? REPO_ROOT;
  if (spec.fixedNow) await page.clock.setFixedTime(new Date(spec.fixedNow));
  await page.goto(new URL(spec.route, baseUrl).toString(), {
    // Not networkidle: demo profiles keep posting analytics beacons, so the
    // network never goes quiet. The spec's waitFor selector plus fonts and
    // decoded images are the readiness signal.
    waitUntil: 'load',
    timeout: 120_000,
  });
  await page.locator(spec.waitFor).first().waitFor({ timeout: 60_000 });
  await waitForFontsAndImages(page, spec.id, paths.readyTimeoutMs);
  // Next dev overlays and toasts are not product UI.
  await page.addStyleTag({
    content:
      'nextjs-portal,[data-nextjs-toast],[data-sonner-toaster]{display:none!important}',
  });
  // Hiding is belt and braces: the element must not exist at all.
  // Focus rings are interaction state, not the product moment. Focus traps
  // (dialogs, drawers) re-focus after a blur, so suppress the styling of the
  // focused element instead of moving focus.
  await page.addStyleTag({
    content:
      ':focus,:focus-visible{outline:none!important;box-shadow:none!important;--tw-ring-shadow:0 0 #0000!important;--tw-ring-offset-shadow:0 0 #0000!important}',
  });
  const clip = await cropBox(page, spec);
  await assertNoDevChrome(page, spec.id, clip);
  const facts = await readCaptureFacts(page, spec.id, clip);
  const dpr = shotDpr(spec);
  const png = await page.screenshot({
    clip,
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  });

  // Publish the capture's own pixels. Never resample: a resize softens text.
  const meta = await sharp(png).metadata();
  assertNativeCapture({
    id: spec.id,
    cssWidth: clip.width,
    cssHeight: clip.height,
    displayWidth: spec.displayWidth,
    dpr,
    pixelWidth: meta.width ?? 0,
    pixelHeight: meta.height ?? 0,
  });
  const resized = sharp(png);
  mkdirSync(outDir, { recursive: true });
  // Match the existing screenshot export's same-directory temporary + rename
  // pattern. Validate the complete pair before publishing either final path.
  const stage = mkdtempSync(path.join(outDir, '.product-shot-'));
  const published: string[] = [];
  const prior = new Set<string>();
  let retainRecovery = false;
  try {
    const avifPath = path.join(stage, `${spec.id}.avif`);
    const webpPath = path.join(stage, `${spec.id}.webp`);
    const info = await resized
      .clone()
      .avif({ quality: 58, effort: 7, chromaSubsampling: '4:4:4' })
      .toFile(avifPath);
    await resized.clone().webp({ quality: 82, effort: 6 }).toFile(webpPath);
    const bytes = {
      avif: statSync(avifPath).size,
      webp: statSync(webpPath).size,
    };
    const oversized = oversizedFormats(spec.id, bytes);
    if (oversized.length > 0) throw new Error(oversized.join('; '));
    const entry = {
      width: info.width,
      height: info.height,
      sourceHash: hashShotSources(repoRoot, spec.sources),
      specHash: hashShotSpec(spec),
      renderedAt: new Date().toISOString(),
      sources: [...spec.sources],
      bytes,
      capture: {
        dpr,
        cssWidth: clip.width,
        cssHeight: clip.height,
        minTextPx: facts.minTextPx,
        truncated: [],
        emptyArt: [],
        artSlots: facts.artSlots,
      },
    } satisfies ManifestEntry;
    for (const format of ['avif', 'webp']) {
      const file = `${spec.id}.${format}`;
      if (existsSync(path.join(outDir, file))) {
        copyFileSync(
          path.join(outDir, file),
          path.join(stage, file + '.previous')
        );
        prior.add(file);
      }
    }
    for (const format of ['avif', 'webp']) {
      const file = `${spec.id}.${format}`;
      renameSync(path.join(stage, file), path.join(outDir, file));
      published.push(file);
    }
    return entry;
  } catch (error) {
    const recoveryErrors: unknown[] = [];
    for (const file of published.reverse()) {
      try {
        if (prior.has(file))
          renameSync(
            path.join(stage, file + '.previous'),
            path.join(outDir, file)
          );
        else rmSync(path.join(outDir, file));
      } catch (recoveryError) {
        recoveryErrors.push(recoveryError);
      }
    }
    if (recoveryErrors.length) {
      retainRecovery = true;
      throw new AggregateError(
        [error, ...recoveryErrors],
        'Shot publication failed; recovery files retained at ' + stage
      );
    }
    throw error;
  } finally {
    if (!retainRecovery) rmSync(stage, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseRenderArgs(process.argv.slice(2), process.env);
  const manifest = readManifest();
  const shots = selectShots(
    REPO_ROOT,
    PRODUCT_SHOTS as readonly ProductShotSpec[],
    manifest.shots,
    args
  );
  if (shots.length === 0) {
    process.stdout.write('[shots] nothing to render\n');
    return;
  }

  const browser = await chromium.launch();
  const failures: string[] = [];
  try {
    for (const spec of shots.flatMap(expandVariants)) {
      const context = await browser.newContext(
        syntheticBrowser({
          viewport: SCREENSHOT_VIEWPORTS[spec.viewport],
          deviceScaleFactor: shotDpr(spec),
          colorScheme: spec.theme === 'dark' ? 'dark' : 'light',
          reducedMotion: 'reduce',
        })
      );
      const page = await context.newPage();
      const started = Date.now();
      try {
        manifest.shots[spec.id] = await renderShot(page, args.baseUrl, spec);
        const entry = manifest.shots[spec.id];
        process.stdout.write(
          `[shots] ${spec.id} ${entry.width}x${entry.height} avif=${entry.bytes.avif} webp=${entry.bytes.webp} ${Date.now() - started}ms\n`
        );
      } catch (error) {
        failures.push(`${spec.id}: ${(error as Error).message}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const sorted = Object.fromEntries(
    Object.entries(manifest.shots).sort(([a], [b]) => a.localeCompare(b))
  );
  writeFileSync(
    MANIFEST_PATH,
    `${JSON.stringify({ ...manifest, shots: sorted }, null, 2)}\n`
  );
  if (failures.length > 0) {
    process.stderr.write(`[shots] failed:\n${failures.join('\n')}\n`);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (
  invokedPath &&
  import.meta.url === pathToFileURL(path.resolve(invokedPath)).href
) {
  void main().catch((error: unknown) => {
    process.stderr.write(`[shots] ${String(error)}\n`);
    process.exitCode = 1;
  });
}
