import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('work IA shell chrome capture', () => {
  it.each([
    'apps/web/lib/app-shell/sidebar-ia.ts',
    'apps/web/lib/app-shell/workspaces.ts',
    'apps/web/components/features/dashboard/dashboard-nav/shell-nav-helpers.ts',
  ])('captures the loaded /app/chat shell for %s', file => {
    expect(routeChangedFiles([file])).toEqual({
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('captures the Releases table when the shared cn changes (JOV-17923)', () => {
    const result = routeChangedFiles(['apps/web/lib/utils.ts']);
    expect(result.routes).toContain('/app/library?view=releases');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});
