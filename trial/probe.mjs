// Real differences only: let both browsers settle, compare again, then print what each says about the odd ones.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
const [index] = process.argv.slice(2);
const stories = Object.values(JSON.parse(readFileSync(index, 'utf8')).entries).filter(e => e.type === 'story');
const step = Math.floor(stories.length / 60);
const ids = stories.filter((_, i) => i % step === 0).slice(0, 60).map(s => s.id);
const chrome = await chromium.launch({ args: ['--font-render-hinting=none'] }), blood = await chromium.connectOverCDP('http://127.0.0.1:9222');
const url = id => `http://127.0.0.1:6006/iframe.html?id=${id}&viewMode=story`;
const open = async (b, id) => {
  const c = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const p = await c.newPage(); await p.goto(url(id));
  await p.waitForFunction(() => document.querySelector('#storybook-root')?.childElementCount > 0, null, { timeout: 8000 });
  await p.waitForTimeout(1200); return [c, p];
};
const raw = png => sharp(png).removeAlpha().raw().toBuffer();
const shots = {};
await Promise.all([0, 1, 2].map(async k => { for (let i = k; i < ids.length; i += 3) { const id = ids[i]; const o = {};
  for (const [n, b] of [['chrome', chrome], ['blood', blood]]) try { const [c, p] = await open(b, id); o[n] = { png: await p.screenshot(), text: (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, '') }; await c.close(); } catch (e) { o[n] = { error: String(e).slice(0, 120) }; }
  if (o.chrome.png && o.blood.png) { const [x, y] = [await raw(o.chrome.png), await raw(o.blood.png)]; let d = 0; for (let j = 0; j < x.length; j += 3) if (Math.abs(x[j] - y[j]) + Math.abs(x[j + 1] - y[j + 1]) + Math.abs(x[j + 2] - y[j + 2]) > 60) d++; o.diff = d / (x.length / 3); o.same = o.chrome.text === o.blood.text; }
  shots[id] = o; } }));
const all = Object.entries(shots), ok = all.filter(([, o]) => o.diff !== undefined);
console.log('SETTLED both', ok.length, 'within2pct', ok.filter(([, o]) => o.diff <= 0.02).length, 'within0.5pct', ok.filter(([, o]) => o.diff <= 0.005).length, 'sameTextNoSpaces', ok.filter(([, o]) => o.same).length, 'errors', JSON.stringify(all.filter(([, o]) => o.diff === undefined).map(([id, o]) => [id, o.chrome.error, o.blood.error])));
for (const [id, o] of ok.sort((a, b) => b[1].diff - a[1].diff).slice(0, 10)) {
  console.log('WORST', id, o.diff.toFixed(4), o.same);
  if (o.diff > 0.004) { const [a, b] = await Promise.all([o.chrome.png, o.blood.png].map(p => sharp(p).resize(640).toBuffer())); console.log('IMG', id, (await sharp({ create: { width: 1290, height: 400, channels: 3, background: '#f0f' } }).composite([{ input: a, left: 0, top: 0 }, { input: b, left: 650, top: 0 }]).jpeg({ quality: 70 }).toBuffer()).toString('base64')); }
}
const long = 'Midnight Drive is a driving synth-pop single built for late-night playlists. It pairs a pulsing bassline with bright, widescreen synths. '.repeat(2);
const cases = {
  attr: `<textarea rows=1 style="field-sizing:content;width:300px;font:14px sans-serif">${long}</textarea>`,
  block100: `<div style="width:300px"><textarea rows=1 style="display:block;width:100%;field-sizing:content;resize:none;border:0;padding:0;font:14px sans-serif">${long}</textarea></div>`,
  js: `<textarea rows=1 style="display:block;width:300px;field-sizing:content;font:14px sans-serif"></textarea>`,
  sheet: `<style>textarea{field-sizing:content;width:300px;font:14px sans-serif}</style><textarea rows=1>${long}</textarea>`,
  norows: `<textarea style="field-sizing:content;width:300px;font:14px sans-serif">${long}</textarea>`,
  autosize: `<textarea rows=1 style="width:300px;font:14px sans-serif">${long}</textarea><script>const t=document.querySelector('textarea');t.style.height='auto';t.style.height=t.scrollHeight+'px'</script>`,
};
for (const [n, b] of [['chrome', chrome], ['blood', blood]]) {
  const c = await b.newContext(), p = await c.newPage();
  for (const [k, html] of Object.entries(cases)) {
    await p.setContent(`<!doctype html><body>${html}`);
    if (k === 'js') await p.evaluate(v => { document.querySelector('textarea').value = v; }, long);
    console.log('CASE', n, k, JSON.stringify(await p.evaluate(() => { const t = document.querySelector('textarea'); return { supports: CSS.supports('field-sizing', 'content'), computed: getComputedStyle(t).fieldSizing, h: t.offsetHeight, scroll: t.scrollHeight }; })));
  }
  await c.close();
  const [c2, q] = await open(b, 'jovie-chatpitchcard-states--permission-denied');
  console.log('PITCH', n, JSON.stringify(await q.evaluate(() => [...document.querySelectorAll('textarea')].map(t => ({ supports: CSS.supports('field-sizing', 'content'), computed: getComputedStyle(t).fieldSizing, h: t.offsetHeight, scroll: t.scrollHeight, inline: t.getAttribute('style'), w: t.offsetWidth, font: getComputedStyle(t).font })))));
  await c2.close();
  const [c3, r] = await open(b, 'features-admin-hud-founderfunneldrilldown-states--long-content-records');
  console.log('WIDTH', n, JSON.stringify(await r.evaluate(() => { const w = document.createTreeWalker(document.querySelector('#storybook-root'), 4), out = []; while (w.nextNode() && out.length < 14) { const x = document.createRange(); x.selectNodeContents(w.currentNode); const s = getComputedStyle(w.currentNode.parentElement); out.push([w.currentNode.data.slice(0, 50), +x.getBoundingClientRect().width.toFixed(2), s.fontSize, s.fontWeight, s.letterSpacing, s.fontFeatureSettings, s.fontVariationSettings, s.fontFamily.slice(0, 40), s.fontOpticalSizing, s.textRendering]); } return out; })));
  await c3.close();
}
process.exit(0);
