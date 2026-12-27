import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { build } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const result = await build({
  root,
  configFile: false,
  logLevel: 'error',
  resolve: { alias: { '@': root } },
  define: { 'process.env': '{}', 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    lib: {
      entry: path.resolve(root, 'tests/helpers/chat-speed-stream.tsx'),
      formats: ['iife'],
      name: 'chatSpeed',
    },
  },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const [bundle] = Array.isArray(result) ? result : [result];

async function measure() {
  const page = await browser.newPage();
  try {
    page.on('pageerror', error => console.error(error));
    await page.route('**/*', route => route.abort());
    await page.addScriptTag({ content: bundle.output[0].code });
    await page.waitForFunction(() => globalThis.chatResult, undefined, {
      timeout: 15000,
    });
    return await page.evaluate(() => globalThis.chatResult);
  } finally {
    await page.close();
  }
}

const middle = values => values.toSorted((a, b) => a - b)[1];

try {
  // A new browser's first page also pays for its own start, so it is not
  // counted. The middle of three replies keeps one busy moment from deciding.
  await measure();
  const samples = [];
  for (let run = 0; run < 3; run += 1) samples.push(await measure());
  console.table(samples);
  for (const sample of samples) {
    assert.equal(sample.layout_shift, 0, 'reply shifted layout');
    assert.ok(sample.frames >= 20, 'too few frames to judge');
    assert.notEqual(sample.first_word_ms, null, 'first word missing');
  }
  assert.ok(
    middle(samples.map(sample => sample.p95)) <= 50,
    'streaming frame p95 > 50 ms'
  );
  const toWord = middle(samples.map(sample => sample.byteToWord));
  assert.ok(toWord >= 0 && toWord <= 100, 'first word > 100 ms after bytes');
} finally {
  await browser.close();
}
