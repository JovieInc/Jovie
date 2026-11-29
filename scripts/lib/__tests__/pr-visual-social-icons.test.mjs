import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('PR visual capture routing for brand glyph data (JOV-7140)', () => {
  it('routes brand glyph data to the public profile that renders it', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/social-icons/icon-data.ts',
        'apps/web/lib/social-icons/normalize.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
