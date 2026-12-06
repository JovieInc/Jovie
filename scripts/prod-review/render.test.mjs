// ci-lane: script-contract-node group=checks
/**
 * Unit tests for the production page reviewer's rendering model: the CSS
 * cascade, horizontal layout, the accent-pack color test and the bounded
 * site loader.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildPalette, classify, parseColor, tintOf } from './color.mjs';
import { buildCascade, computedStyle, prop } from './css-cascade.mjs';
import { DEFAULT_ENV, parseCss } from './css-parse.mjs';
import { findFirst, parseHtml } from './html.mjs';
import { contentBox } from './layout.mjs';
import { loadPalettes } from './palette.mjs';
import {
  liveFetcher,
  loadSite,
  sitemapPaths,
  snapshotFetcher,
} from './site.mjs';

test('css: unlayered rules beat layered ones, later layers beat earlier, specificity breaks ties', () => {
  const css = `@layer base, components;
    @layer components { .a { color: #111111 } }
    @layer base { .a.b { color: #222222 } }
    .a { margin-left: 4px }
    #x { margin-left: 8px }
    .a { color: #333333 }`;
  const { body } = parseHtml('<body><div id="x" class="a b">t</div></body>');
  const style = computedStyle(
    buildCascade([css]),
    findFirst(body, e => e.tag === 'div')
  );
  assert.equal(prop(style, 'color'), '#333333');
  assert.equal(prop(style, 'margin-left'), '8px');
  assert.ok(parseCss(css).rules.length >= 4);
});

test('layout: the .public-container edge follows the gutter token and the content max', () => {
  const css =
    ':root{--gut:2.5rem;--max:1298px}body{margin:0}.c{width:min(100% - (var(--gut) * 2), var(--max));margin-inline:auto}.p{padding-left:24px}';
  const { body } = parseHtml(
    '<html><body><div class="c"><h1>Col</h1></div><section class="p"><h2>Pad</h2></section></body></html>'
  );
  const h1 = findFirst(body, e => e.tag === 'h1');
  const h2 = findFirst(body, e => e.tag === 'h2');
  assert.equal(contentBox(buildCascade([css]), h1).x, 71);
  assert.equal(
    contentBox(buildCascade([css], { ...DEFAULT_ENV, width: 1280 }), h1).x,
    40
  );
  assert.equal(contentBox(buildCascade([css]), h2).x, 24);
  assert.ok(
    contentBox(buildCascade([`${css}.c{position:absolute}`]), h1).reason,
    'absolute layout is unmeasurable, not guessed'
  );
});

// --- color ----------------------------------------------------------------

const { palette } = loadPalettes();

test('color: neutrals, the six pack accents and their tints are on pack; other hues are not', () => {
  for (const hex of ['#0a0a0a', '#ffffff', '#8a8f98'])
    assert.equal(classify(parseColor(hex), palette).kind, 'neutral', hex);
  for (const hex of [
    '#11afff',
    '#8e56f5',
    '#f52bb5',
    '#ff7800',
    '#3ffa8b',
    '#f72a36',
  ])
    assert.equal(classify(parseColor(hex), palette).kind, 'pack', hex);
  assert.equal(
    classify(parseColor('#c7edff'), palette).kind,
    'pack',
    'ion tinted toward white'
  );
  assert.ok(tintOf(parseColor('#c7edff'), parseColor('#11afff')));
  for (const hex of ['#24f6d2', '#22c1fc', '#1db954'])
    assert.equal(classify(parseColor(hex), palette).kind, 'off-pack', hex);
  assert.equal(
    classify(parseColor('rgb(36 246 210 / 0.01)'), palette).kind,
    'invisible'
  );
});

test('color: modern color syntaxes parse to the same sRGB', () => {
  const ion = parseColor('#11afff');
  for (const form of [
    'rgb(17, 175, 255)',
    'rgb(17 175 255 / 100%)',
    'color-mix(in srgb, #11afff 100%, transparent)',
  ]) {
    const c = parseColor(form);
    assert.ok(c, form);
    assert.ok(
      Math.abs(c.r - ion.r) < 0.01 &&
        Math.abs(c.g - ion.g) < 0.01 &&
        Math.abs(c.b - ion.b) < 0.01,
      form
    );
  }
  assert.ok(parseColor('oklch(0.7 0.15 240)'));
  assert.equal(buildPalette({ accents: { ion: '#11afff' } }).length, 1);
});

// --- site loader ----------------------------------------------------------

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, ua: init.headers['user-agent'] });
    const path = new URL(url).pathname;
    const body = routes[path];
    return {
      status: body === undefined ? 404 : 200,
      url,
      text: async () =>
        body ?? '<html><body><h1>Page not found</h1></body></html>',
    };
  };
  return { impl, calls };
}

test('site: the page budget is enforced, the sitemap counts toward it, and stylesheets load once', async () => {
  const pageHtml =
    '<html><head><link rel="stylesheet" href="/s.css"></head><body><h1>x</h1></body></html>';
  const routes = {
    '/sitemap.xml':
      '<loc>https://jov.ie/solutions/a</loc><loc>https://evil.test/solutions/b</loc>',
    '/s.css': 'body{}',
  };
  for (const p of ['/', '/a', '/b', '/solutions/a']) routes[p] = pageHtml;
  const { impl, calls } = fakeFetch(routes);
  const fetcher = liveFetcher({ base: 'https://jov.ie', fetchImpl: impl });
  const site = await loadSite(
    {
      base: 'https://jov.ie',
      maxPageLoads: 4,
      routes: [
        { path: '/', kind: 'marketing' },
        { path: '/a', kind: 'marketing' },
        { path: '/b', kind: 'marketing' },
      ],
      discover: {
        sitemap: '/sitemap.xml',
        prefixes: ['/solutions/'],
        kind: 'marketing',
        max: 3,
      },
      probes: [{ path: '/zz', why: 'x' }],
    },
    fetcher
  );
  assert.equal(fetcher.stats.pageLoads, 4);
  assert.equal(fetcher.stats.assetLoads, 1);
  assert.match(
    site.errors.join('\n'),
    /page budget 4 reached; not read: \/solutions\/a, \/zz/
  );
  assert.ok(calls.every(c => c.ua.startsWith('JovieProdReviewer/')));
  assert.deepEqual(
    sitemapPaths(routes['/sitemap.xml'], 'https://jov.ie', ['/solutions/']),
    ['/solutions/a']
  );
});

test('site: a snapshot replays offline and a missing page is kept with its error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'prod-review-snap-'));
  writeFileSync(
    join(dir, '_.json'),
    JSON.stringify({
      url: 'https://jov.ie/',
      status: 200,
      finalUrl: 'https://jov.ie/',
      body: '<html><body><h1>Home</h1></body></html>',
    })
  );
  const site = await loadSite(
    {
      base: 'https://jov.ie',
      maxPageLoads: 5,
      routes: [
        { path: '/', kind: 'marketing' },
        { path: '/gone', kind: 'marketing' },
      ],
      probes: [],
    },
    snapshotFetcher({ base: 'https://jov.ie', dir })
  );
  assert.equal(site.pages[0].status, 200);
  assert.equal(site.pages[1].error, 'not in snapshot');
});
