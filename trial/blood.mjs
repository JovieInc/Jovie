// Same 60 stories in Chromium and Blood Browser: load time, text, screenshot.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
const [index, out] = process.argv.slice(2);
const stories = Object.values(JSON.parse(readFileSync(index, 'utf8')).entries).filter(e => e.type === 'story');
const step = Math.floor(stories.length / 60);
const picked = stories.filter((_, i) => i % step === 0).slice(0, 60).map(s => s.id);
async function visit(browser, id) {
  const started = performance.now();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:6006/iframe.html?id=${id}&viewMode=story`, { timeout: 20_000 });
    await page.waitForFunction(() => document.querySelector('#storybook-root')?.childElementCount > 0, null, { timeout: 15_000 });
    const text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').trim();
    const png = await page.screenshot({ timeout: 15_000 });
    return { ms: performance.now() - started, text, png };
  } catch (error) {
    return { ms: performance.now() - started, error: String(error).slice(0, 300) };
  } finally {
    await context.close().catch(() => {});
  }
}
const raw = png => sharp(png).resize(1280, 800, { fit: 'fill' }).removeAlpha().raw().toBuffer();
const chrome = await chromium.launch();
const blood = await chromium.connectOverCDP('http://127.0.0.1:9222');
const rows = [];
for (const id of picked) {
  const a = await visit(chrome, id);
  const b = await visit(blood, id);
  let diff = null;
  if (a.png && b.png) {
    const [x, y] = await Promise.all([raw(a.png), raw(b.png)]);
    let changed = 0;
    for (let i = 0; i < x.length; i += 3) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 60) changed++;
    diff = changed / (1280 * 800);
  }
  if (b.png) writeFileSync(`${out}/${id}-blood.png`, b.png);
  if (a.png) writeFileSync(`${out}/${id}-chrome.png`, a.png);
  rows.push({ id, chromeText: a.text?.slice(0, 400), bloodText: b.text?.slice(0, 400), chromeMs: a.ms, bloodMs: b.ms, chromeError: a.error, bloodError: b.error, sameText: a.text !== undefined && a.text === b.text, diff });
  writeFileSync(`${out}/blood.json`, JSON.stringify(rows, null, 1));
}
const ok = rows.filter(r => !r.chromeError && !r.bloodError);
const mid = key => ok.map(r => r[key]).sort((p, q) => p - q)[Math.floor(ok.length / 2)];
console.log({ stories: rows.length, bothLoaded: ok.length, bloodFailed: rows.filter(r => r.bloodError).length, sameText: ok.filter(r => r.sameText).length, within2pct: ok.filter(r => r.diff <= 0.02).length, chromeMedian: mid('chromeMs'), bloodMedian: mid('bloodMs') });
process.exit(0);
