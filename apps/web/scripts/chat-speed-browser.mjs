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
try {
  const page = await browser.newPage();
  page.on('pageerror', error => console.error(error));
  await page.route('**/*', route => route.abort());
  const [bundle] = Array.isArray(result) ? result : [result];
  await page.addScriptTag({ content: bundle.output[0].code });
  await page.waitForFunction(() => globalThis.chatResult, undefined, {
    timeout: 15000,
  });
  const sample = await page.evaluate(() => globalThis.chatResult);
  console.log(sample);
  assert.equal(sample.layout_shift, 0, 'reply shifted layout');
  assert.ok(
    sample.frames >= 20 && sample.p95 <= 50,
    'streaming frame p95 > 50 ms or insufficient frames'
  );
  assert.ok(
    sample.first_word_ms !== null &&
      sample.byteToWord >= 0 &&
      sample.byteToWord <= 100,
    'first word missing or > 100 ms after bytes'
  );
} finally {
  await browser.close();
}
