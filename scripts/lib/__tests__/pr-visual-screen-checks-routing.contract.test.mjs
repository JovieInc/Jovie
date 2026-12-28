import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('a change to the screen checks runs the screen checks', () => {
  for (const file of [
    'apps/web/tests/e2e/utils/route-dom-painted-ink.ts',
    'apps/web/tests/product-screenshots/fixtures/route-dom-painted-rules-fixtures.ts',
    'apps/web/tests/product-screenshots/route-dom-painted-baseline.json',
  ]) {
    const result = routeChangedFiles([file]);
    assert.equal(result.shouldReview, true, file);
    assert.deepEqual(result.routes, ['/'], file);
  }
});
