import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('the public command demo is reviewed on its own route, not the homepage', () => {
  const demo = 'apps/web/lib/marketing/CommandPaletteSurface.tsx';
  const landing = 'apps/web/app/(marketing)/product/command-palette';
  for (const file of [
    demo,
    `${landing}/CommandPaletteLanding.tsx`,
    `${landing}/page.tsx`,
  ]) {
    const { routes, missingCoverage } = routeChangedFiles([file]);
    assert.deepEqual(routes, ['/product/command-palette']);
    assert.equal(missingCoverage, undefined);
  }
  assert.equal(
    routeChangedFiles(['apps/web/lib/marketing/UnknownPublicSurface.tsx'])
      .review_status,
    'unavailable'
  );
});
