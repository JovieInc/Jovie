import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('home content record and focus trap routing', () => {
  it('captures the public home when the marketing-page record changes', () => {
    expect(
      routeChangedFiles(['apps/web/lib/content-records/marketing-page.ts'])
    ).toEqual({
      shouldReview: true,
      routes: ['/'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('treats the dialog focus trap hook as behavior, not paint', () => {
    expect(
      routeChangedFiles(['apps/web/lib/a11y/modal-focus-boundary.ts'])
        .shouldReview
    ).toBe(false);
  });

  it('still reports other lib files as unsupported surfaces', () => {
    expect(
      routeChangedFiles(['apps/web/lib/content-records/kind.ts'])
        .missingCoverage
    ).toEqual([
      {
        file: 'apps/web/lib/content-records/kind.ts',
        reason: 'unsupported-surface',
      },
    ]);
  });
});
