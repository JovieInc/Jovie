import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  isEnforced,
  loadBindings,
  validateBindings,
} from '../design/pen-bindings-lib.mjs';
import {
  compareHomepage,
  exportFrames,
  selectsHomepage,
} from './figma-diff.mjs';
import { classifyRoutes, compareSection } from './pen-diff-lib.mjs';
import {
  encodePng,
  fillRect,
  solidImage,
  stretchedPair,
} from './pen-still-diff-lib.mjs';

const T = { ssimMin: 0.82, boxAspectTolerance: 0.1 };
const card = (w, h, x) => {
  const img = solidImage(w, h, [3, 4, 6, 255]);
  fillRect(img, x, 8, 30, 20, [200, 210, 230, 255]);
  fillRect(img, 4, 40, 40, 4, [245, 247, 251, 255]);
  return img;
};
const approved = { by: 'tim', at: '2026-11-07T12:00:00Z', receipt: 'r1' };
const entry = (over = {}) => ({
  enforce: true,
  sources: ['apps/web/app/(home)/**'],
  approved,
  viewports: {
    1440: [{ section: 'hero', still: 's.png', sha256: 'ab' }],
    390: [],
  },
  ...over,
});
const cfg = { ignoreSourceGlobs: ['**/*.test.*'] };
const pricing = {
  sources: ['apps/web/app/(marketing)/pricing/**'],
  viewports: {},
};

test('the real manifest validates and, with nothing enforced, never fails a PR', () => {
  const bindings = loadBindings();
  assert.deepEqual(validateBindings(bindings), []);
  const files = Object.values(bindings.routes).flatMap(r =>
    r.sources.map(s => s.replace(/\*+.*$/, 'x.tsx'))
  );
  const r = classifyRoutes({ bindings, config: cfg, changedFiles: files });
  const anyEnforced = Object.values(bindings.routes).some(isEnforced);
  if (!anyEnforced) assert.equal(r.failures.length, 0);
});

test('bound route with matching changed source is checked', () => {
  const r = classifyRoutes({
    bindings: { routes: { '/': entry() } },
    config: cfg,
    changedFiles: ['apps/web/app/(home)/page.tsx'],
    stillChangedAt: {},
  });
  assert.deepEqual(
    r.toCheck.map(x => x.route),
    ['/']
  );
  assert.equal(r.failures.length, 0);
});

test('unrelated and test-only changes do not trigger the gate', () => {
  const r = classifyRoutes({
    bindings: { routes: { '/': entry() } },
    config: cfg,
    changedFiles: ['README.md', 'apps/web/app/(home)/x.test.tsx'],
    stillChangedAt: {},
  });
  assert.equal(r.toCheck.length, 0);
  assert.equal(r.failures.length, 0);
});

test('enforced route without approval fails with the exact message', () => {
  const r = classifyRoutes({
    bindings: { routes: { '/pricing': { ...pricing, enforce: true } } },
    config: cfg,
    changedFiles: ['apps/web/app/(marketing)/pricing/page.tsx'],
    stillChangedAt: {},
  });
  assert.deepEqual(
    r.failures.map(f => f.message),
    ['no approved Pen design for /pricing']
  );
});

test('non-enforced route without approval only warns', () => {
  for (const enforce of [false, undefined]) {
    const r = classifyRoutes({
      bindings: { routes: { '/pricing': { ...pricing, enforce } } },
      config: cfg,
      changedFiles: ['apps/web/app/(marketing)/pricing/page.tsx'],
      stillChangedAt: {},
    });
    assert.equal(r.failures.length, 0);
    assert.match(
      r.warnings[0].message,
      /no approved Pen design for \/pricing \(not enforced\)/
    );
  }
});

test('non-enforced approved route is still rendered but flagged advisory; stale approval only warns', () => {
  const r = classifyRoutes({
    bindings: { routes: { '/': entry({ enforce: false }) } },
    config: cfg,
    changedFiles: ['apps/web/app/(home)/page.tsx', 's.png'],
    stillChangedAt: { 's.png': '2026-11-07T13:00:00Z' },
  });
  assert.equal(r.failures.length, 0);
  assert.equal(r.warnings.length, 1);
  assert.equal(r.toCheck[0].enforced, false);
});

test('binding present but without approved is unbound', () => {
  const r = classifyRoutes({
    bindings: { routes: { '/': entry({ approved: undefined }) } },
    config: cfg,
    changedFiles: ['apps/web/app/(home)/page.tsx'],
    stillChangedAt: {},
  });
  assert.deepEqual(
    r.failures.map(f => f.message),
    ['no approved Pen design for /']
  );
  assert.equal(r.toCheck.length, 0);
});

test('still changed with sources: stale approval fails, fresh passes', () => {
  const base = {
    bindings: { routes: { '/': entry() } },
    config: cfg,
    changedFiles: ['apps/web/app/(home)/page.tsx', 's.png'],
  };
  const stale = classifyRoutes({
    ...base,
    stillChangedAt: { 's.png': '2026-11-07T13:00:00Z' },
  });
  assert.match(
    stale.failures[0].message,
    /approved\.at .* older than the still change/
  );
  const fresh = classifyRoutes({
    ...base,
    stillChangedAt: { 's.png': '2026-11-07T11:00:00Z' },
  });
  assert.equal(fresh.failures.length, 0);
  assert.equal(fresh.toCheck.length, 1);
});

test('identical section passes; recolored/shifted layout fails SSIM; stretched fails box', () => {
  const still = card(100, 60, 10);
  const ok = compareSection(
    { still, render: card(100, 60, 10), box: { width: 100, height: 60 } },
    T
  );
  assert.equal(ok.pass, true);
  assert.ok(ok.ssim > 0.99);
  const moved = compareSection(
    { still, render: card(100, 60, 60), box: { width: 100, height: 60 } },
    T
  );
  assert.equal(moved.ssimPass, false);
  assert.equal(moved.pass, false);
  const tall = compareSection(
    { still, render: card(100, 60, 10), box: { width: 100, height: 140 } },
    T
  );
  assert.equal(tall.boxPass, false);
  assert.equal(tall.pass, false);
  assert.ok(ok.diff.width === 100);
});

test('png encoding used for diff artifacts roundtrips size', () => {
  assert.ok(encodePng(solidImage(2, 2, [0, 0, 0, 255])).length > 8);
});

import { protectedBaselineReason } from './pen-diff-lib.mjs';

test('adoption guard protects Pen stills and bound-route baselines only', () => {
  const bindings = {
    routes: { '/': entry(), '/pricing': { ...pricing } },
  };
  const config = {
    baselinePrefixes: { '/': ['homepage'], '/pricing': ['pricing'] },
  };
  assert.match(
    protectedBaselineReason(
      'docs/pen-stills/home/1440/hero.png',
      bindings,
      config
    ),
    /Pen stills/
  );
  assert.match(
    protectedBaselineReason(
      'apps/web/tests/e2e/__snapshots__/x/homepage-375.png',
      bindings,
      config
    ),
    /has Pen stills/
  );
  assert.equal(
    protectedBaselineReason(
      'apps/web/tests/e2e/__snapshots__/x/pricing-375.png',
      bindings,
      config
    ),
    null
  );
  assert.equal(
    protectedBaselineReason(
      'apps/web/tests/e2e/__snapshots__/x/other.png',
      bindings,
      config
    ),
    null
  );
});

test('the scope selector picks up homepage source and gate changes', () => {
  const sources = ['apps/web/components/homepage/**'];
  const ignored = ['**/*.test.*'];
  assert.equal(
    selectsHomepage(
      ['apps/web/components/homepage/Hero.tsx'],
      sources,
      ignored
    ),
    true
  );
  assert.equal(
    selectsHomepage(
      ['apps/web/components/homepage/Hero.test.tsx'],
      sources,
      ignored
    ),
    false
  );
  assert.equal(
    selectsHomepage(['apps/web/app/(app)/app/page.tsx'], sources, ignored),
    false
  );
  assert.equal(
    selectsHomepage(['scripts/invariants/figma-diff.mjs'], sources, ignored),
    true
  );
});

test('canonical frame exports pass a clean capture and fail seeded drift', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'figma-diff-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const references = join(dir, 'references');
  const { pen: reference, render: candidate } = stretchedPair();
  const clean = encodePng(reference);
  const drift = encodePng(candidate);
  const downloads = [];
  await exportFrames(
    async ({ url }) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.pathname, '/v1/images/9EtbM0FIxqViEJkLJy10qD');
      assert.equal(endpoint.searchParams.get('ids'), '129:502,129:569');
      assert.equal(endpoint.searchParams.get('format'), 'png');
      return {
        status: 200,
        json: () => ({
          images: {
            '129:502': 'https://images.example/desktop',
            '129:569': 'https://images.example/mobile',
          },
        }),
      };
    },
    async (url, options) => {
      assert.equal(options.headers, undefined);
      downloads.push(url);
      return new Response(Uint8Array.from(clean));
    },
    references
  );
  assert.deepEqual(downloads, [
    'https://images.example/desktop',
    'https://images.example/mobile',
  ]);

  const out = join(dir, 'evidence');
  assert.equal(
    await compareHomepage({ capture: async () => clean, references, out }),
    true
  );
  assert.equal(
    await compareHomepage({
      capture: async width => (width === 390 ? drift : clean),
      references,
      out,
    }),
    false
  );
  const receipt = JSON.parse(await readFile(join(out, 'receipt.json'), 'utf8'));
  assert.deepEqual(
    receipt.results.map(({ viewport, pass }) => ({ viewport, pass })),
    [
      { viewport: 1440, pass: true },
      { viewport: 390, pass: false },
    ]
  );
});

test('missing Figma references fail closed before download', async () => {
  await assert.rejects(
    exportFrames(
      async () => ({ status: 200, json: () => ({ images: {} }) }),
      async () => assert.fail('missing frames must not be downloaded'),
      tmpdir()
    ),
    /No HTTPS Figma export for frame 129:502/
  );
});
