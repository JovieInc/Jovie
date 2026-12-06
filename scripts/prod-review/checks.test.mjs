// ci-lane: script-contract-node group=checks
/**
 * Unit tests for the production page reviewer's six rules. Every rule has a
 * clean fixture that must pass and a seeded break that must fail with the
 * finding the 2026-11-28 audit reported against production.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RULES } from './checks-chrome.mjs';
import { claimFor, detectClaims } from './checks-claims.mjs';
import * as F from './fixtures/pages.mjs';
import {
  CHECKS,
  formatResults,
  loadPalettes,
  loadRegistry,
  REPO_ROOT,
  runChecks,
} from './review.mjs';

const palettes = loadPalettes();
const EMPTY_REGISTRY = { detectors: [], claims: [] };

/**
 * @param {object[]} pages
 * @param {{ rule?: string, registry?: object, repoRoot?: string, config?: object }} [options]
 */
function run(
  pages,
  {
    rule,
    registry = EMPTY_REGISTRY,
    repoRoot = REPO_ROOT,
    config = F.config(),
  } = {}
) {
  const [result] = runChecks(
    { pages },
    { config, registry, repoRoot, palettes, only: [rule] }
  );
  return result;
}

const messages = result => result.findings.map(f => f.message).join('\n');

test('every rule is wired into the reviewer exactly once', () => {
  assert.deepEqual(CHECKS.map(c => c.rule).sort(), Object.values(RULES).sort());
});

// --- one header -----------------------------------------------------------

test('header: pages that share the homepage nav pass', () => {
  const result = run(
    [
      F.home(),
      F.page('/pricing', 'marketing', F.html({ main: F.columnMain() })),
    ],
    { rule: RULES.header }
  );
  assert.equal(result.checked, 1);
  assert.deepEqual(result.findings, []);
});

test('header: a page with its own nav fails (HDR-01, HDR-03)', () => {
  const brand = F.page(
    '/brand',
    'marketing',
    F.html({
      head: F.header({
        presentation: 'homepage-embedded',
        links: [
          ['Product', '/product'],
          ['Pricing', '/pricing'],
          ['Claim your free profile', '/signup'],
        ],
      }),
    })
  );
  const bare = F.page('/legal/terms', 'marketing', F.html({ head: '' }));
  const result = run([F.home(), brand, bare], { rule: RULES.header });
  const text = messages(result);
  assert.match(
    text,
    /header presentation "homepage-embedded" \(homepage: "marketing"\)/
  );
  assert.match(text, /missing Customers -> \/customers/);
  assert.match(text, /not on homepage Claim your free profile -> \/signup/);
  assert.match(text, /no site header in the server HTML/);
  assert.equal(result.findings.length, 2);
});

test('header: reordered nav fails and an unreadable page is reported, not skipped', () => {
  const reordered = F.page(
    '/about',
    'marketing',
    F.html({ head: F.header({ links: [...F.NAV].reverse() }) })
  );
  const down = {
    path: '/support',
    kind: 'marketing',
    url: `${F.BASE}/support`,
    error: 'timeout',
  };
  const result = run([F.home(), reordered, down], { rule: RULES.header });
  assert.match(messages(result), /nav order differs/);
  assert.match(messages(result), /page could not be read \(timeout\)/);
});

// --- one footer -----------------------------------------------------------

test('footer: pages that share the homepage footer pass', () => {
  const result = run([F.home(), F.page('/pricing', 'marketing', F.html())], {
    rule: RULES.footer,
  });
  assert.deepEqual(result.findings, []);
});

test('footer: a second footer variant and an added CTA band fail (IA-03)', () => {
  const playlists = F.page(
    '/playlists',
    'marketing',
    F.html({
      foot: F.footer({
        variant: 'expanded',
        links: ['/legal/terms', '/legal/privacy', '/blog'],
        ctaBand: true,
      }),
    })
  );
  const text = messages(run([F.home(), playlists], { rule: RULES.footer }));
  assert.match(text, /footer variant "expanded" \(homepage: "regular"\)/);
  assert.match(text, /3 footer links \(homepage: 2\)/);
  assert.match(text, /not on homepage \/blog/);
  assert.match(text, /adds a footer CTA band/);
});

// --- container edge -------------------------------------------------------

test('container: the column edge is derived from production tokens, not hardcoded', () => {
  const result = run(
    [
      F.home(),
      F.page('/pricing', 'marketing', F.html({ main: F.columnMain() })),
    ],
    { rule: RULES.container }
  );
  assert.equal(result.expected, 71);
  assert.deepEqual(result.findings, []);
  const wide = F.config({
    viewport: { width: 1920, height: 1080, colorScheme: 'dark' },
  });
  assert.equal(
    run([F.home()], { rule: RULES.container, config: wide }).expected,
    311
  );
});

test('container: a page on its own column fails with the measured edge (CW-01..CW-04)', () => {
  const brand = F.page(
    '/brand',
    'marketing',
    F.html({ main: '<div class="narrow"><h1>Brand</h1></div>' })
  );
  const result = run([F.home(), brand], { rule: RULES.container });
  assert.match(
    messages(result),
    /content starts at 320px, not the 71px column/
  );
});

test('container: a page with no measurable heading fails as unproven', () => {
  const empty = F.page(
    '/changelog',
    'marketing',
    F.html({ main: '<p>No headings</p>' })
  );
  assert.match(
    messages(run([F.home(), empty], { rule: RULES.container })),
    /edge is unproven/
  );
});

// --- 404 ------------------------------------------------------------------

test('404: one design with the site header passes', () => {
  const result = run(
    [F.home(), F.notFound('/zz-a'), F.notFound('/blog/zz-b')],
    { rule: RULES.notFound }
  );
  assert.equal(result.checked, 2);
  assert.deepEqual(result.findings, []);
});

test('404: several designs, a missing header, a soft 200 and split titles fail (HDR-04, ERR-01, ERR-02)', () => {
  const pages = [
    F.home(),
    F.notFound('/zz-a'),
    F.notFound('/tim/zz-b', {
      heading: 'Profile not found',
      withHeader: false,
      status: 200,
    }),
    F.notFound('/blog/zz-c', {
      heading: 'Content Not Found',
      title: 'Blog Post | Jovie',
    }),
  ];
  const text = messages(run(pages, { rule: RULES.notFound }));
  assert.match(text, /missing page answers HTTP 200, not 404/);
  assert.match(text, /no site header in the 404 server HTML/);
  assert.match(text, /3 different 404 designs ship/);
  assert.match(text, /404 pages disagree on <title>: .*"Blog Post \| Jovie"/);
});

test('404: a not-found heading streamed only in the flight payload counts as a design', () => {
  const streamed = F.page(
    '/product/zz-d',
    'not-found',
    `${F.html({ main: '' })}<script>self.__next_f.push([1,"[\\"$\\",\\"h1\\",null,{\\"className\\":\\"t\\",\\"children\\":\\"We can't find that page.\\"}]"])</script>`,
    404
  );
  const text = messages(
    run([F.home(), F.notFound('/zz-a'), streamed], { rule: RULES.notFound })
  );
  assert.match(
    text,
    /2 different 404 designs ship: .*"We can't find that page\."/
  );
});

// --- claims ---------------------------------------------------------------

function claimsRepo() {
  const root = mkdtempSync(join(tmpdir(), 'prod-review-claims-'));
  mkdirSync(join(root, 'lib'), { recursive: true });
  writeFileSync(
    join(root, 'lib', 'spec.ts'),
    'export const listen = STREAMING_DSP_KEYS.length;\n'
  );
  return `${root}/`;
}

const REGISTRY = {
  detectors: [
    {
      id: 'service-count',
      pattern: '\\b\\d{1,4}\\+?\\s+streaming\\s+services\\b',
      flags: 'gi',
    },
    {
      id: 'ai-capability',
      pattern: '\\bAI[- ]powered\\b|\\bmarketing\\s+automation\\b',
      flags: 'gi',
    },
    { id: 'coming-soon', pattern: '\\bcoming\\s+soon\\b', flags: 'gi' },
  ],
  claims: [
    {
      id: 'streaming-service-count',
      detector: 'service-count',
      match: 'streaming',
      proof: [
        {
          kind: 'codebase-contains',
          file: 'lib/spec.ts',
          text: 'STREAMING_DSP_KEYS.length',
        },
        { kind: 'release-lists-at-least', page: '/tim/song' },
      ],
    },
    {
      id: 'coming-soon',
      detector: 'coming-soon',
      match: '.',
      proof: [{ kind: 'never', why: 'no empty capability pages' }],
    },
  ],
};

const release = (n = 3) =>
  F.page(
    '/tim/song',
    'artist',
    F.html({
      main: ['spotify', 'apple', 'youtube', 'tidal']
        .slice(0, n)
        .map(k => `<a data-dsp-provider="${k}">${k}</a>`)
        .join(''),
    })
  );

test('claims: a registered claim whose proof holds passes', () => {
  const home = F.page(
    '/',
    'marketing',
    F.html({ main: '<p>Listed on 3 streaming services.</p>' })
  );
  const result = run([home, release(3)], {
    rule: RULES.claims,
    registry: REGISTRY,
    repoRoot: claimsRepo(),
  });
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.proven, ['streaming-service-count']);
});

test('claims: an overstated, an unregistered and a never-true claim fail (TRU-01, TRU-02, TRU-05)', () => {
  const home = F.page(
    '/',
    'marketing',
    F.html({
      main: '<p>Reach fans on 36 streaming services with AI-powered music marketing automation.</p><h2>Playlists coming soon</h2>',
    })
  );
  const text = messages(
    run([home, release(3)], {
      rule: RULES.claims,
      registry: REGISTRY,
      repoRoot: claimsRepo(),
    })
  );
  assert.match(
    text,
    /claim streaming-service-count "36 streaming services" is unproven: claims 36; live \/tim\/song lists 3/
  );
  assert.match(text, /unregistered ai-capability claim "AI-powered"/);
  assert.match(
    text,
    /claim coming-soon "coming soon" is unproven: no empty capability pages/
  );
});

test('claims: a proof that names a missing source file fails rather than passing', () => {
  const home = F.page(
    '/',
    'marketing',
    F.html({ main: '<p>Listed on 3 streaming services.</p>' })
  );
  const root = mkdtempSync(join(tmpdir(), 'prod-review-claims-empty-'));
  const text = messages(
    run([home, release(3)], {
      rule: RULES.claims,
      registry: REGISTRY,
      repoRoot: `${root}/`,
    })
  );
  assert.match(text, /lib\/spec\.ts does not exist/);
});

test('claims: text hidden from readers is not a claim', () => {
  const home = F.page(
    '/',
    'marketing',
    F.html({
      main: '<p hidden>coming soon</p><span class="sr-only">coming soon</span>',
    })
  );
  assert.deepEqual(
    run([home], { rule: RULES.claims, registry: REGISTRY }).findings,
    []
  );
});

test('claims: a live trial promised on a page must be stated on /pricing (real registry)', () => {
  const registry = loadRegistry();
  const withTrial = F.page(
    '/legal/terms',
    'marketing',
    F.html({ main: '<p>New profiles start with a 14-day trial.</p>' })
  );
  const pricing = text =>
    F.page('/pricing', 'marketing', F.html({ main: `<p>${text}</p>` }));
  const failing = run([withTrial, pricing('Pro is $12/month.')], {
    rule: RULES.claims,
    registry,
  });
  assert.match(
    messages(failing),
    /claim pro-trial .* \/pricing does not state it/
  );
  const passing = run(
    [withTrial, pricing('New profiles start with a 14-day trial.')],
    { rule: RULES.claims, registry }
  );
  assert.deepEqual(passing.findings, []);
});

test('claims registry: every claim names a known detector and every codebase proof names a real file', () => {
  const registry = loadRegistry();
  const detectors = new Set(registry.detectors.map(d => d.id));
  for (const d of registry.detectors)
    assert.doesNotThrow(() => new RegExp(d.pattern, d.flags), d.id);
  for (const claim of registry.claims) {
    assert.ok(
      detectors.has(claim.detector),
      `${claim.id} uses unknown detector ${claim.detector}`
    );
    assert.ok(claim.proof.length > 0, `${claim.id} has no proof`);
    for (const step of claim.proof.filter(s => s.kind.startsWith('codebase-')))
      assert.ok(
        existsSync(join(REPO_ROOT, step.file)),
        `${claim.id} proof file ${step.file} is missing`
      );
  }
  const hits = detectClaims(
    'Works with 47 services recognized and 36 streaming services',
    registry
  );
  assert.deepEqual(
    hits.map(h => claimFor(h, registry)?.id),
    ['recognized-service-count', 'streaming-service-count']
  );
});

// --- colors ---------------------------------------------------------------

test('colors: neutrals, pack accents, exempt service logos and marks inside a verified badge pass', () => {
  const pricing = F.page(
    '/pricing',
    'marketing',
    F.html({
      main: `${F.columnMain()}<a class="cta">Start</a><span class="verified-badge">Verified</span><span data-dsp-icon="spotify"><b class="spotify">Spotify</b></span>`,
    })
  );
  const result = run([F.home(), pricing], { rule: RULES.colors });
  assert.equal(result.checked, 2);
  assert.deepEqual(result.findings, []);
});

test('colors: an off-pack paint and a loose verified mark fail (CLR-01)', () => {
  const page = F.page(
    '/artist-profiles',
    'marketing',
    F.html({
      main: '<div class="glow">Proof</div><span class="mark-loose">x</span>',
    })
  );
  const result = run([F.home(), page], { rule: RULES.colors });
  const text = messages(result);
  assert.match(text, /#24f6d2 background-color via \.glow \(nearest mint/);
  assert.match(text, /#0084d1 color via \.mark-loose/);
  assert.equal(result.findings[0].evidence.length, 2);
});

// --- runner ---------------------------------------------------------------

test('a crashing check becomes a red finding, never a silent pass', () => {
  const broken = { ...F.config(), colors: undefined };
  const [result] = runChecks(
    { pages: [F.home()] },
    { config: broken, registry: EMPTY_REGISTRY, palettes, only: [RULES.colors] }
  );
  assert.equal(result.crashed, true);
  assert.match(messages(result), /reviewer error/);
  assert.match(
    formatResults([result], { errors: ['sitemap down'] }),
    /^FAIL prod-review-colors .*\nWARN read sitemap down$/
  );
});
