import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('public waitlist entry capture routing', () => {
  it.each([
    'apps/web/components/features/waitlist/WaitlistPublicLanding.tsx',
    'apps/web/components/features/waitlist/WaitlistPublicLanding.stories.tsx',
  ])('routes %s to /waitlist without unsupported-surface gaps', file => {
    expect(routeChangedFiles([file])).toEqual({
      shouldReview: true,
      routes: ['/waitlist'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
