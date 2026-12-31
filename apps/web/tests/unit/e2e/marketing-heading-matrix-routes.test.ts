import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  filterBaselineToRoutes,
  filterVolatileMarketingHeadingRoutes,
  headingMatrixScope,
  headingMatrixTestTimeoutMs,
  marketingPageRouteForFile,
  resolveHeadingMatrixRoutes,
  selectPrHeadingMatrixRoutes,
} from '../../e2e/utils/marketing-heading-matrix-routes';

vi.mock('@/lib/engineering-publication', () => ({
  hasPublishedEngineeringStories: vi.fn(),
}));

import { hasPublishedEngineeringStories } from '@/lib/engineering-publication';

const hasPublishedEngineeringStoriesMock = vi.mocked(
  hasPublishedEngineeringStories
);

describe('marketing-heading-matrix-routes', () => {
  it('maps marketing page files to paths', () => {
    expect(
      marketingPageRouteForFile('apps/web/app/(marketing)/pricing/page.tsx')
    ).toBe('/pricing');
    expect(marketingPageRouteForFile('apps/web/app/page.tsx')).toBe('/');
  });

  it('merges smoke, capture routes, and touched pages for PR', () => {
    const routes = selectPrHeadingMatrixRoutes({
      captureRoutes: ['/about'],
      changedFiles: ['apps/web/app/(marketing)/launch/page.tsx'],
    });
    expect(routes).toEqual(
      expect.arrayContaining([
        '/',
        '/pricing',
        '/download',
        '/about',
        '/launch',
      ])
    );
  });

  beforeEach(() => {
    hasPublishedEngineeringStoriesMock.mockReset();
  });

  it('drops /engineering when the index redirects to changelog', async () => {
    hasPublishedEngineeringStoriesMock.mockResolvedValue(false);
    await expect(
      filterVolatileMarketingHeadingRoutes([
        '/',
        APP_ROUTES.ENGINEERING,
        '/changelog',
      ])
    ).resolves.toEqual(['/', '/changelog']);
  });

  it('keeps /engineering when a story is published', async () => {
    hasPublishedEngineeringStoriesMock.mockResolvedValue(true);
    await expect(
      filterVolatileMarketingHeadingRoutes(['/', APP_ROUTES.ENGINEERING])
    ).resolves.toEqual(['/', APP_ROUTES.ENGINEERING]);
  });

  it('filters baseline entries to selected routes', () => {
    const entries = [
      '/ 320 h1 foo widow []',
      '/pricing 1440 h2 bar lines []',
      '/blog/old 390 h1 baz widow []',
    ];
    expect(filterBaselineToRoutes(entries, ['/'])).toEqual([entries[0]]);
    expect(filterBaselineToRoutes(entries, ['/', '/pricing'])).toEqual([
      entries[0],
      entries[1],
    ]);
  });

  it('uses env routes in PR scope', () => {
    const prevScope = process.env.MARKETING_HEADING_MATRIX_SCOPE;
    const prevRoutes = process.env.MARKETING_HEADING_MATRIX_ROUTES;
    process.env.MARKETING_HEADING_MATRIX_SCOPE = 'pr';
    process.env.MARKETING_HEADING_MATRIX_ROUTES = JSON.stringify([
      '/',
      '/launch',
    ]);
    try {
      expect(headingMatrixScope()).toBe('pr');
      expect(resolveHeadingMatrixRoutes(['/', '/launch', '/blog/x'])).toEqual([
        '/',
        '/launch',
      ]);
      expect(headingMatrixTestTimeoutMs(5, 'pr')).toBeLessThanOrEqual(
        9 * 60_000
      );
    } finally {
      process.env.MARKETING_HEADING_MATRIX_SCOPE = prevScope;
      process.env.MARKETING_HEADING_MATRIX_ROUTES = prevRoutes;
    }
  });
});
