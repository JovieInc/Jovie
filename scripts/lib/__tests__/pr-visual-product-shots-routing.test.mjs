import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('product shot surface route', () => {
  it('captures the artist-profiles page for the product shot reader', () => {
    const result = routeChangedFiles([
      'apps/web/lib/screenshots/product-shots.ts',
    ]);
    expect(result.routes).toContain('/artist-profiles');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

it('captures both marketing routes when the artist-profile flags change', () => {
  expect(routeChangedFiles(['apps/web/lib/featureFlags.ts'])).toEqual({
    shouldReview: true,
    routes: ['/artist-profiles', '/solutions/artists'],
    reason: 'ui-change',
    review_status: 'advisory',
  });
});
