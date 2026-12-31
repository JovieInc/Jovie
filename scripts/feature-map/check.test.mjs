import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runCheck } from './check.mjs';
import {
  evaluateFeatureMap,
  featureMatches,
  gapKey,
  measureGaps,
  validateMap,
} from './lib.mjs';

const feature = {
  id: 'claim',
  title: 'Claim',
  owner: '@itstimwhite',
  routes: ['/claim'],
  routePrefixes: ['/claim'],
  prefixes: ['apps/web/app/claim/'],
  files: [],
  tests: ['apps/web/tests/e2e/claim-checkout.spec.ts'],
  invariants: [],
  revision: 1,
};

const map = {
  schema: 'jovie-feature-map/v1',
  updatedAt: '2026-12-30',
  features: [feature],
};

test('prefix and listed tests match product paths', () => {
  assert.equal(featureMatches(feature, 'apps/web/app/claim/page.tsx'), true);
  assert.equal(
    featureMatches(feature, 'apps/web/tests/e2e/claim-checkout.spec.ts'),
    true
  );
  assert.equal(featureMatches(feature, 'apps/web/app/billing/page.tsx'), false);
});

test('gap keys collapse app routes to the first segment', () => {
  assert.equal(
    gapKey('apps/web/app/dev/hero-shell/page.tsx'),
    'apps/web/app/dev'
  );
  assert.equal(gapKey('apps/web/components/foo.tsx'), 'apps/web/components');
});

test('validateMap requires schema, owner, and existing listed paths', () => {
  const root = mkdtempSync(join(tmpdir(), 'feature-map-'));
  mkdirSync(join(root, 'apps/web/tests/e2e'), { recursive: true });
  writeFileSync(
    join(root, 'apps/web/tests/e2e/claim-checkout.spec.ts'),
    'ok\n'
  );
  assert.deepEqual(validateMap(map, { root }), []);
  assert.ok(validateMap({ schema: 'nope', features: [] }).length > 0);
});

test('changing a mapped file without updating the entry fails', () => {
  const files = [
    'apps/web/app/claim/page.tsx',
    'apps/web/app/dev/page.tsx',
    'apps/web/tests/e2e/claim-checkout.spec.ts',
  ];
  const baseline = measureGaps(map, files);
  const fail = evaluateFeatureMap({
    root: process.cwd(),
    map,
    baseline,
    files,
    changed: ['apps/web/app/claim/page.tsx'],
    baseMap: map,
  });
  assert.equal(fail.ok, false);
  assert.match(
    fail.errors.join('\n'),
    /without updating its feature-map entry/
  );

  const updated = {
    ...map,
    features: [{ ...feature, revision: 2 }],
  };
  const pass = evaluateFeatureMap({
    root: process.cwd(),
    map: updated,
    baseline,
    files,
    changed: [
      'apps/web/app/claim/page.tsx',
      'docs/agent-context/feature-map.json',
    ],
    baseMap: map,
  });
  assert.equal(pass.ok, true);
});

test('pre-land checkout without map artifacts passes closed skip', () => {
  const root = mkdtempSync(join(tmpdir(), 'feature-map-preland-'));
  mkdirSync(join(root, 'apps/web/app/claim'), { recursive: true });
  writeFileSync(join(root, 'apps/web/app/claim/page.tsx'), 'export {};\n');
  const result = runCheck({ root, base: 'HEAD' });
  assert.equal(result.ok, true);
  assert.equal(result.skipped, 'feature-map-not-landed');
});

test('new unmapped product files grow the shrink-only baseline and fail', () => {
  const files = ['apps/web/app/claim/page.tsx', 'apps/web/app/dev/page.tsx'];
  const baseline = { 'apps/web/app/dev': 1 };
  const grown = evaluateFeatureMap({
    root: process.cwd(),
    map,
    baseline,
    files: [...files, 'apps/web/app/dev/extra.tsx'],
    changed: ['apps/web/app/dev/extra.tsx'],
    baseMap: map,
    bootstrap: true,
  });
  assert.equal(grown.ok, false);
  assert.match(grown.errors.join('\n'), /unmapped product gap grew/);
});
