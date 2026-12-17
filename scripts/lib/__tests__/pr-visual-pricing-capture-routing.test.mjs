import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

/**
 * /pricing is a public marketing route. Before this mapping its comparison
 * component resolved to `unsupported-surface`, so the hosted Rendered UI lane
 * failed closed on every pricing change with no route it could capture.
 */
describe('Pricing marketing capture routing', () => {
  it.each([
    'apps/web/components/features/pricing/PricingComparisonChart.tsx',
    'apps/web/components/marketing/artist-profile/ArtistProfileLandingPage.css',
    'apps/web/app/(marketing)/pricing/page.tsx',
  ])('routes %s to /pricing', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toEqual(['/pricing']);
    expect(result.missingCoverage).toBeUndefined();
    expect(result.review_status).toBe('advisory');
  });

  it('keeps an unrelated public surface unavailable instead of guessing', () => {
    expect(
      routeChangedFiles(['apps/web/lib/marketing/UnknownPublicSurface.tsx'])
        .review_status
    ).toBe('unavailable');
  });
});
