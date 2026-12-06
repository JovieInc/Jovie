// ci-lane: script-contract-node group=checks
/**
 * Unit tests for the production page reviewer's HTML and CSS readers: what a
 * server-rendered page shows, and how production stylesheets parse at the
 * reviewer's 1440px dark desktop viewport.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_ENV,
  INITIAL_LAYER,
  mediaApplies,
  parseCss,
} from './css-parse.mjs';
import {
  matchesCompounds,
  parseSelectorList,
  specificity,
} from './css-select.mjs';
import { evalLength, resolveVars } from './css-values.mjs';
import {
  applyStreamedSegments,
  decodeEntities,
  findFirst,
  flightPayload,
  inlineStyles,
  parseHtml,
  stylesheetHrefs,
  titles,
  visibleText,
} from './html.mjs';

// --- HTML -----------------------------------------------------------------

test('html: visible text skips hidden, aria-hidden, screen-reader-only and script content', () => {
  const { body } = parseHtml(
    '<body><p>Shown &amp; read</p><p hidden>gone</p><span aria-hidden="true">deco</span><span class="sr-only">sr</span><script>x()</script><!-- c --></body>'
  );
  assert.equal(visibleText(body).replace(/\s+/g, ' ').trim(), 'Shown & read');
});

test('html: streamed Suspense segments are swapped into their placeholders', () => {
  const doc = parseHtml(
    '<body><main><template id="B:0"></template><p>loading</p></main><div hidden id="S:0"><h1>Streamed</h1></div><script>$RC("B:0","S:0")</script></body>'
  );
  applyStreamedSegments(doc.root);
  const h1 = findFirst(doc.body, e => e.tag === 'h1');
  assert.ok(h1);
  assert.equal(
    findFirst(
      doc.body,
      e => e.tag === 'main' && findFirst(e, x => x === h1)
    ) !== null,
    true
  );
});

// --- CSS ------------------------------------------------------------------

test('css: media queries are evaluated at the 1440px dark desktop viewport', () => {
  const holds = query => mediaApplies([query], DEFAULT_ENV);
  assert.equal(holds('(min-width: 1024px)'), true);
  assert.equal(holds('(max-width: 767px)'), false);
  assert.equal(holds('(width >= 64rem)'), true);
  assert.equal(holds('(prefers-color-scheme: light)'), false);
  assert.equal(holds('print'), false);
  assert.equal(
    mediaApplies(['(min-width: 768px)', '(max-width: 1023px)'], DEFAULT_ENV),
    false,
    'nested @media all hold'
  );
});

test('css: @layer and @media context is kept on each rule, in source order', () => {
  const { rules } = parseCss(
    '@layer base{.a{color:red}} @media (min-width:1024px){.b{margin:0}} .c{padding:1px}'
  );
  assert.deepEqual(
    rules.map(r => [r.selector, r.layer ?? null, r.media.length]),
    [
      ['.a', 'base', 0],
      ['.b', null, 1],
      ['.c', null, 0],
    ]
  );
});

test('css: selectors match by class, attribute, combinator and :not, with CSS specificity', () => {
  const { body } = parseHtml(
    '<html><body><main class="m"><section data-kind="hero"><h1 class="t x">T</h1></section></main></body></html>'
  );
  const h1 = findFirst(body, e => e.tag === 'h1');
  const matches = sel =>
    parseSelectorList(sel).some(s => matchesCompounds(h1, s.compounds));
  assert.equal(matches('main h1.t'), true);
  assert.equal(matches('[data-kind=hero] > .x'), true);
  assert.equal(matches('main > h1'), false);
  assert.equal(matches('h1:not(.x)'), false);
  assert.equal(matches('[data-kind^=he] h1, .nope'), true);
  const [s] = parseSelectorList('#a .b[c] d');
  assert.deepEqual(specificity(s.compounds), [1, 2, 1]);
});

test('css: custom properties resolve and calc/min evaluate to pixels', () => {
  assert.equal(resolveVars('var(--g, 2rem)', new Map()), '2rem');
  assert.equal(resolveVars('var(--g)', new Map([['--g', '3px']])), '3px');
  const ctx = {
    percentBase: 1440,
    vw: 1440,
    vh: 900,
    rootFontPx: 16,
    fontPx: 16,
  };
  assert.equal(evalLength('min(100% - (2.5rem * 2), 1298px)', ctx), 1298);
  assert.equal(evalLength('calc(50% - 20px)', ctx), 700);
  assert.equal(evalLength('clamp(1rem, 5vw, 48px)', ctx), 48);
});

test('html: a page yields its stylesheets, inline styles, title and decoded flight payload', () => {
  const src =
    '<html><head><title>A &amp; B</title><link rel="stylesheet" href="/_next/a.css"><link rel="preload" href="/x.css"><style>.s{}</style></head>' +
    '<body><script>self.__next_f.push([1,"hello \\"q\\""])</script></body></html>';
  const doc = parseHtml(src);
  assert.deepEqual(stylesheetHrefs(doc), ['/_next/a.css']);
  assert.deepEqual(inlineStyles(doc), ['.s{}']);
  assert.deepEqual(titles(doc), ['A & B']);
  assert.equal(flightPayload(src), 'hello "q"');
  assert.equal(decodeEntities('&lt;&#39;&#x41;'), "<'A");
});

test('css: @supports not() is skipped, @property seeds the initial layer, !important is kept', () => {
  const { rules } = parseCss(
    '@supports (display:grid){.g{display:grid}} @supports not (display:grid){.n{color:red}} @property --a{syntax:"<color>";inherits:false;initial-value:#fff} .i{color:red !important}'
  );
  assert.deepEqual(
    rules.map(r => r.selector),
    ['.g', ':root', '.i']
  );
  assert.equal(rules[1].layer, INITIAL_LAYER);
  assert.deepEqual(rules[1].declarations, [
    { prop: '--a', value: '#fff', important: false },
  ]);
  assert.equal(rules[2].declarations[0].important, true);
});
