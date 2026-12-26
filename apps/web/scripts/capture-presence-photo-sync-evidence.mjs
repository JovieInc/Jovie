#!/usr/bin/env node
import { access, mkdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { syntheticBrowser } from '../../../scripts/lib/synthetic-browser.cjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const HTML_PATH = path.join(ROOT, 'scripts/presence-photo-sync-evidence.html');
const OUT_DIR =
  process.env.PRESENCE_PHOTO_SYNC_EVIDENCE_DIR ??
  '/cursor/stores/bc-e002334e-11db-461f-9c83-e7b6b3b929e9/media/presence-identity';

const SHOTS = [
  {
    state: 'mismatch',
    desktop: 'impl-fix-desktop.png',
    mobile: 'impl-fix-mobile.png',
  },
  {
    state: 'recorded',
    desktop: 'impl-fix-recorded-desktop.png',
    mobile: 'impl-fix-recorded-mobile.png',
  },
  {
    state: 'stale',
    desktop: 'impl-fix-stale-desktop.png',
    mobile: 'impl-fix-stale-mobile.png',
  },
  {
    state: 'missing',
    desktop: 'impl-fix-missing-desktop.png',
    mobile: 'impl-fix-missing-mobile.png',
  },
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const html = await readFile(HTML_PATH);
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const shot of SHOTS) {
      const url = `http://127.0.0.1:${port}/?state=${shot.state}`;
      const desktop = await browser.newPage(
        syntheticBrowser({
          colorScheme: 'dark',
          viewport: { width: 1280, height: 800 },
        })
      );
      await desktop.goto(url, { waitUntil: 'networkidle' });
      await desktop.waitForSelector('[data-testid="presence-photo-sync-rail"]');
      await desktop.screenshot({
        path: path.join(OUT_DIR, shot.desktop),
        fullPage: true,
      });
      await desktop.close();

      const mobile = await browser.newPage(
        syntheticBrowser({
          colorScheme: 'dark',
          viewport: { width: 390, height: 844 },
        })
      );
      await mobile.goto(url, { waitUntil: 'networkidle' });
      await mobile.waitForSelector('[data-testid="presence-photo-sync-rail"]');
      await mobile.screenshot({
        path: path.join(OUT_DIR, shot.mobile),
        fullPage: true,
      });
      await mobile.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  for (const shot of SHOTS) {
    await access(path.join(OUT_DIR, shot.desktop));
    await access(path.join(OUT_DIR, shot.mobile));
  }
  console.log(`Wrote evidence to ${OUT_DIR}`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
