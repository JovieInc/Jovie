import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('Person facts visual routing', () => {
  it('captures the demo fixture and recognizes the database schema as non-rendering', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/db/schema/creator-person-facts.ts',
        'apps/web/components/features/demo/mock-dashboard-data.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/releases'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
