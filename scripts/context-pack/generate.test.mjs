import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPack, estimateTokens, selectFeatures } from './generate.mjs';

const map = {
  schema: 'jovie-feature-map/v1',
  features: [
    {
      id: 'claim',
      title: 'Claim',
      owner: '@itstimwhite',
      routes: ['/claim'],
      routePrefixes: ['/claim'],
      prefixes: ['apps/web/app/claim/'],
      files: [],
      tests: ['apps/web/tests/e2e/claim-checkout.spec.ts'],
      invariants: ['claim result exists'],
    },
    {
      id: 'billing',
      title: 'Billing and payments',
      owner: '@itstimwhite',
      routes: ['/billing'],
      routePrefixes: ['/billing'],
      prefixes: ['apps/web/app/billing/'],
      files: [],
      tests: [],
      invariants: [],
    },
  ],
};

test('selects the claim feature from a Linear title', () => {
  const selected = selectFeatures(map, {
    issue: 'JOV-1',
    title: 'Fix claim checkout layout',
    body: '',
    files: [],
  });
  assert.deepEqual(
    selected.map(feature => feature.id),
    ['claim']
  );
});

test('does not match short route tokens inside unrelated words', () => {
  const noisy = {
    schema: 'jovie-feature-map/v1',
    features: [
      ...map.features,
      {
        id: 'marketing',
        title: 'Marketing and public site',
        owner: '@itstimwhite',
        routes: ['/ai'],
        routePrefixes: ['/'],
        prefixes: ['apps/web/app/(marketing)/'],
        files: [],
        tests: [],
        invariants: [],
      },
    ],
  };
  const selected = selectFeatures(noisy, {
    issue: 'JOV-1',
    title: 'Fix claim checkout layout',
    body: '',
    files: [],
  });
  assert.deepEqual(
    selected.map(feature => feature.id),
    ['claim']
  );
});

test('builds a bounded pack with metrics and no network', () => {
  let clock = 1000;
  const pack = buildPack({
    root: process.cwd(),
    input: {
      issue: 'JOV-18498',
      title: 'Claim checkout',
      body: 'Update /claim',
      files: [],
    },
    map,
    now: () => {
      clock += 5;
      return clock;
    },
    run: (cmd, args) => {
      if (cmd === 'git') return { status: 0, stdout: 'abc1234 fix claim\n' };
      if (cmd === 'gbrain')
        return { status: 1, stdout: '', error: new Error('offline') };
      return { status: 1, stdout: '' };
    },
  });
  assert.equal(pack.schema, 'jovie-context-pack/v1');
  assert.equal(pack.features[0].id, 'claim');
  assert.equal(pack.gbrain.status, 'unavailable');
  assert.ok(pack.metrics.tokens > 0);
  assert.equal(pack.metrics.elapsedMs, 5);
  assert.ok(estimateTokens(pack.markdown) <= pack.metrics.tokens + 1);
  assert.match(pack.markdown, /do not reread the repo/);
});
