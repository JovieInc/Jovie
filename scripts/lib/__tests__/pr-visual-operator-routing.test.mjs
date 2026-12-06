import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('operator surface and brand routing', () => {
  it('does not read "ops" inside "Desktop" as an operator surface', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/profile/ProfileDesktopSurface.tsx',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it.each([
    'apps/web/app/admin/page.tsx',
    'apps/web/components/features/admin/AdminPanel.tsx',
    'apps/web/components/features/dashboard/AdminTable.tsx',
    'apps/web/components/features/dashboard/DevConsole.tsx',
    'apps/web/components/features/dashboard/ops-board.tsx',
    'apps/web/components/features/dashboard/ops/Board.tsx',
  ])('keeps a real operator path unsupported: %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toEqual([]);
    expect(result.review_status).toBe('unavailable');
    expect(result.missingCoverage).toEqual([
      { file, reason: 'unsupported-surface' },
    ]);
  });

  it('captures admin metrics and the shared number formatter through their rendered stories', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/admin/MetricsChart.tsx',
        'apps/web/lib/utils/format-number.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: [
        '/iframe.html?id=features-admin-metricschart--populated&viewMode=story',
        '/iframe.html?id=organisms-table-cells-datavalue--ready&viewMode=story',
      ],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('captures the public /brand page', () => {
    expect(routeChangedFiles(['apps/web/app/brand/page.tsx'])).toEqual({
      shouldReview: true,
      routes: ['/brand'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
    expect(routeChangedFiles(['apps/web/app/brand/layout.tsx']).routes).toEqual(
      ['/brand']
    );
  });
});
