import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('authenticated setup surface route', () => {
  it.each([
    'apps/web/app/app/(shell)/setup/page.tsx',
    'apps/web/app/app/(shell)/setup/SetupShellCanvas.tsx',
    'apps/web/lib/app-shell/setup-mode-registry.ts',
  ])('captures the setup canvas for %s', file => {
    expect(routeChangedFiles([file])).toEqual({
      shouldReview: true,
      routes: ['/app/setup'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
