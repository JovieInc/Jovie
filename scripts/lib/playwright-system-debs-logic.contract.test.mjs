import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cachedDebsSatisfied,
  mustFallbackToMirrorAfterCorruptCache,
  shouldSaveSystemDebsCache,
} from './playwright-system-debs-logic.mjs';

test('cache hit: satisfied cached debs skip mirror fetch', () => {
  assert.equal(cachedDebsSatisfied({ debCount: 3, dryRunOk: true }), true);
  assert.equal(
    mustFallbackToMirrorAfterCorruptCache({
      debCount: 3,
      dpkgOk: true,
      dryRunOk: true,
    }),
    false
  );
});

test('cache miss: no debs forces mirror path', () => {
  assert.equal(cachedDebsSatisfied({ debCount: 0, dryRunOk: false }), false);
});

test('corrupt cache: bad debs or dry-run failure falls back to mirror', () => {
  assert.equal(
    mustFallbackToMirrorAfterCorruptCache({
      debCount: 2,
      dpkgOk: false,
      dryRunOk: false,
    }),
    true
  );
  assert.equal(
    mustFallbackToMirrorAfterCorruptCache({
      debCount: 2,
      dpkgOk: true,
      dryRunOk: false,
    }),
    true
  );
});

test('save only after mirror fetch on hosted runners with cache enabled', () => {
  assert.equal(
    shouldSaveSystemDebsCache({
      cacheMode: 'true',
      runnerEnv: 'github-hosted',
      cacheHit: 'false',
      fetched: 'true',
    }),
    true
  );
  assert.equal(
    shouldSaveSystemDebsCache({
      cacheMode: 'restore',
      runnerEnv: 'github-hosted',
      cacheHit: 'false',
      fetched: 'true',
    }),
    false
  );
});
