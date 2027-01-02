#!/usr/bin/env node
import { syntheticBrowser } from '../lib/synthetic-browser.cjs';
// Capture the homepage for the buyer pair (scripts/buyer-eval/homepage-pair.mjs):
// a desktop and a phone JPEG screenshot of the first screens, plus the visible
// text, from a locally served build with mock env. Writes manifest.json with
// a sha256 per file so a capture cannot be swapped after the fact.
//
//   node scripts/buyer-eval/homepage-capture.mjs --url http://localhost:3230/ --out DIR --sha SHA

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/web');

/** What a buyer sees first: about three desktop screens and two phone screens. */
const VIEWS = Object.freeze([
  {
    name: 'desktop',
    width: 1280,
    height: 800,
    clipHeight: 2400,
    mobile: false,
  },
  { name: 'phone', width: 390, height: 844, clipHeight: 1700, mobile: true },
]);
const MAX_TEXT_CHARS = 6000;

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function normalizeText(text, max = MAX_TEXT_CHARS) {
  return String(text ?? '')
    .split('\n')
    .map(line => line.replace(/\s+/gu, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, max);
}

export function writeManifest(out, { sha, url, views, text }) {
  const textFile = 'text.txt';
  writeFileSync(join(out, textFile), text);
  const manifest = {
    schema: 'jovie.homepage-capture/v1',
    sha,
    url,
    capturedAt: new Date().toISOString(),
    views: views.map(view => ({
      name: view.name,
      file: view.file,
      width: view.width,
      sha256: sha256(readFileSync(join(out, view.file))),
    })),
    textFile,
    textSha256: sha256(text),
  };
  writeFileSync(
    join(out, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  return manifest;
}

async function capture({ url, out, sha }) {
  const require = createRequire(join(WEB, 'package.json'));
  const { chromium } = require('playwright');
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const written = [];
  let text = '';
  try {
    for (const view of VIEWS) {
      const context = await browser.newContext(
        syntheticBrowser({
          viewport: { width: view.width, height: view.height },
          isMobile: view.mobile,
          hasTouch: view.mobile,
          deviceScaleFactor: 1,
          reducedMotion: 'reduce',
        })
      );
      const page = await context.newPage();
      const response = await page.goto(url, {
        waitUntil: 'networkidle',
        timeout: 60_000,
      });
      if (!response?.ok())
        throw new Error(`homepage returned ${response?.status()}`);
      await page.waitForTimeout(500);
      const height = Math.min(
        view.clipHeight,
        await page.evaluate(() => document.documentElement.scrollHeight)
      );
      const file = `${view.name}.jpg`;
      await page.screenshot({
        path: join(out, file),
        fullPage: true,
        type: 'jpeg',
        quality: 70,
        animations: 'disabled',
        clip: { x: 0, y: 0, width: view.width, height },
      });
      if (!view.mobile)
        text = normalizeText(await page.locator('body').innerText());
      written.push({ ...view, file });
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (!text) throw new Error('homepage has no visible text');
  return writeManifest(out, { sha, url, views: written, text });
}

/** @returns {{ url: string, out: string, sha: string }} */
function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!['--url', '--out', '--sha'].includes(flag) || value == null)
      throw new Error(
        'usage: homepage-capture.mjs --url URL --out DIR --sha SHA'
      );
    args[flag.slice(2)] = value;
  }
  if (!args.url || !args.out || !/^[0-9a-f]{40}$/u.test(args.sha ?? ''))
    throw new Error(
      'usage: homepage-capture.mjs --url URL --out DIR --sha SHA (40-char sha)'
    );
  return { url: args.url, out: args.out, sha: args.sha };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  capture(parseArgs(process.argv.slice(2)))
    .then(manifest =>
      process.stdout.write(
        `captured ${manifest.views.length} views of ${manifest.url}\n`
      )
    )
    .catch(error => {
      console.error(
        `::error::homepage capture failed: ${error?.message ?? error}`
      );
      process.exit(1);
    });
}
