import { expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

it.each([
  'apps/web/lib/billing/public-pricing-features.ts',
  'apps/web/lib/entitlements/registry.ts',
])('captures public pricing when its copy source changes (%s)', file => {
  expect(routeChangedFiles([file])).toEqual({
    shouldReview: true,
    routes: ['/pricing'],
    reason: 'ui-change',
    review_status: 'advisory',
  });
});
