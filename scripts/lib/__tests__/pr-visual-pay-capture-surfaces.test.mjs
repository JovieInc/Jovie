import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('Pay marketing capture routing', () => {
  it('routes PayLanding changes to /pay (JOV-17137)', () => {
    expect(
      routeChangedFiles(['apps/web/components/features/pay/PayLanding.tsx'])
    ).toEqual({
      shouldReview: true,
      routes: ['/pay'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
