import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FALLBACK_AT,
  withKeyScreens,
} from '../../../.github/scripts/pr-visual-key-screens.mjs';

const at = Date.parse(FALLBACK_AT);
const web = { file: 'apps/web/lib/a.ts', reason: 'unsupported-surface' };
const mac = {
  file: 'apps/macos/Jovie/A.swift',
  reason: 'unsupported-surface',
};
const plan = {
  shouldReview: true,
  routes: ['/pricing'],
  review_status: 'unavailable',
  missingCoverage: [web],
};

test('a file the router cannot place fails until the deadline', () => {
  assert.equal(withKeyScreens(plan, at - 1), plan);
});

test('from the deadline it is checked on the key screens', () => {
  const after = withKeyScreens(plan, at);
  assert.deepEqual(after.routes, [
    '/',
    '/app/chat',
    '/demo/showcase/public-profile',
    '/pricing',
  ]);
  assert.equal(after.missingCoverage, undefined);
  assert.equal(after.review_status, 'advisory');
  assert.deepEqual(after.keyScreenFiles, [web.file]);
});

test('a native file still fails', () => {
  const after = withKeyScreens({ ...plan, missingCoverage: [web, mac] }, at);
  assert.deepEqual(after.missingCoverage, [mac]);
  assert.equal(after.review_status, 'unavailable');
});

test('the required workflow uses it', () => {
  const workflow = readFileSync(
    new URL('../../../.github/workflows/pr-visual-review.yml', import.meta.url),
    'utf8'
  );
  assert.match(workflow, /withKeyScreens\(routeChangedFiles\(/u);
});
