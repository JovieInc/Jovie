import { describe, expect, it } from 'vitest';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import {
  FOUNDER_FUNNEL_CAPTURE_ROUTE,
  FOUNDER_FUNNEL_CAPTURE_ROUTES,
  routeChangedFiles,
} from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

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

const founderFiles = [
  'apps/web/lib/admin/founder-funnel.ts',
  'apps/web/lib/analytics/funnel-view.ts',
  'apps/web/lib/hud/cockpit.ts',
  'apps/web/lib/hud/decision-signals.ts',
  'apps/web/lib/screen-cert/FounderFunnelEvidenceRenderFixture.tsx',
  '.github/scripts/pr-visual-capture-founder-funnel.mjs',
];

describe('founder funnel visual evidence', () => {
  it('captures the unchanged default and both evidence states for the shared route', () => {
    const result = routeChangedFiles([
      'apps/web/app/(dynamic)/renders/surfaces/founder-funnel/page.tsx',
    ]);
    expect(result.routes).toEqual([
      FOUNDER_FUNNEL_CAPTURE_ROUTE,
      ...FOUNDER_FUNNEL_CAPTURE_ROUTES,
    ]);
  });

  it.each(founderFiles)('requires both scoped capture states for %s', file => {
    expect(routeChangedFiles([file])).toEqual({
      shouldReview: true,
      routes: FOUNDER_FUNNEL_CAPTURE_ROUTES,
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('keeps neighbouring unsupported changes blocking when mixed with the fixture', () => {
    const neighbour = 'apps/web/lib/admin/other-funnel.ts';
    expect(routeChangedFiles([neighbour, founderFiles[0]])).toMatchObject({
      routes: FOUNDER_FUNNEL_CAPTURE_ROUTES,
      review_status: 'unavailable',
      missingCoverage: [{ file: neighbour, reason: 'unsupported-surface' }],
    });
  });

  it('rejects a generic screenshot receipt, crossed states, or extra rates', () => {
    const [observed, unknown] = FOUNDER_FUNNEL_CAPTURE_ROUTES;
    const fresh = {
      state: 'founder-funnel-observed',
      claimRate: '75%',
      observedRateCount: 1,
      presentationOnly: true,
    };
    const missing = { state: 'founder-funnel-unknown', presentationOnly: true };
    expect(hasLaunchCaptureState(observed, {})).toBe(false);
    expect(hasLaunchCaptureState(unknown, fresh)).toBe(false);
    expect(hasLaunchCaptureState(observed, missing)).toBe(false);
    expect(
      hasLaunchCaptureState(observed, { ...fresh, observedRateCount: 2 })
    ).toBe(false);
    expect(hasLaunchCaptureState(observed, fresh)).toBe(true);
    expect(hasLaunchCaptureState(unknown, missing)).toBe(true);
  });
});
