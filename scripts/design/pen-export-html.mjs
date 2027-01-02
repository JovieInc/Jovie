import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { syntheticBrowser } from '../lib/synthetic-browser.cjs';

const [file, nodeId, viewport, outPath] = process.argv.slice(2);
const section = /^data-section=([\w-]+)$/.exec(nodeId)?.[1];
if (!section) throw new Error(`Expected data-section=<name>, got ${nodeId}`);

const browser = await chromium.launch().catch(error => {
  if (error.message.includes("Executable doesn't exist"))
    throw new Error('Playwright Chromium is not installed');
  throw error;
});
try {
  const page = await browser.newPage(
    syntheticBrowser({
      viewport: { width: Number(viewport), height: 900 },
      deviceScaleFactor: 1,
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      offline: true,
      serviceWorkers: 'block',
    })
  );
  const failed = new Set();
  page.on('requestfailed', request => failed.add(request.url()));
  await page.route('**/*', route => {
    if (route.request().url().startsWith('file:')) return route.continue();
    failed.add(route.request().url());
    return route.abort();
  });
  await page.goto(pathToFileURL(file).href);
  const target = page.locator(`[data-section="${section}"]`);
  const count = await target.count();
  if (count !== 1)
    throw new Error(
      `${nodeId} matched ${count} elements; expected exactly one`
    );
  await page.evaluate(async () => {
    await Promise.all(
      Array.from(document.images, async image => {
        image.loading = 'eager';
        try {
          await image.decode();
        } catch {
          throw new Error(
            `Image failed to load: ${image.currentSrc || image.src}`
          );
        }
      })
    );
    await document.fonts.ready;
    for (const font of document.fonts)
      if (font.status === 'error')
        throw new Error(`Font failed to load: ${font.family}`);
  });
  if (failed.size)
    throw new Error(
      `Asset failed to load (local files only): ${[...failed].join(', ')}`
    );
  await target.screenshot({
    path: outPath,
    type: 'png',
    animations: 'disabled',
  });
} finally {
  await browser.close();
}
