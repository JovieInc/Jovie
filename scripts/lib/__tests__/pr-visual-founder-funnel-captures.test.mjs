import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  REQUIRED_CAPTURE_VIEWPORTS,
  validateCaptureManifest,
} from '../../../.github/scripts/pr-visual-review.mjs';

const FOUNDER_FUNNEL_ROUTE = '/renders/surfaces/founder-funnel';
const FOUNDER_FUNNEL_FILES = [
  'apps/web/app/(dynamic)/renders/surfaces/founder-funnel/page.tsx',
  'apps/web/components/features/admin/hud/FounderFunnelBand.tsx',
  'apps/web/lib/screen-cert/FounderFunnelRenderFixture.tsx',
  'apps/web/app/app/(shell)/admin/_components/AdminConversionFunnelSection.tsx',
];

describe('founder funnel capture budget', () => {
  it('fits the Founder Funnel and release presentation diff in eight captures', () => {
    const routing = routeChangedFiles([
      ...FOUNDER_FUNNEL_FILES,
      'apps/web/components/atoms/FooterLink.tsx',
      'apps/web/components/molecules/WrappedSocialLink.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.stories.tsx',
    ]);
    expect(routing.routes).toEqual([
      '/iframe.html?id=atoms-footerlink-states--partial-required-only&viewMode=story',
      '/iframe.html?id=molecules-wrappedsociallink-states--partial-internal-link&viewMode=story',
      '/jovie-screen-fixture/screen-cert-release',
      FOUNDER_FUNNEL_ROUTE,
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    const captures = routing.routes.flatMap(route =>
      REQUIRED_CAPTURE_VIEWPORTS.map(viewport => ({
        route,
        viewport,
        status: 'captured',
        path: `${route.replaceAll('/', '-')}-${viewport}.png`,
        observed: route.includes('id=')
          ? { storyId: route.match(/id=([^&]+)/)?.[1] }
          : route === FOUNDER_FUNNEL_ROUTE
            ? {
                state: 'founder-funnel-loaded',
                adminActivation: 17,
                description:
                  'Accounts created during the fixture window. Inspect underlying entities.',
                presentationOnly: true,
              }
            : undefined,
      }))
    );
    expect(captures).toHaveLength(8);
    expect(
      validateCaptureManifest({ routes: routing.routes, captures })
    ).toEqual({ ok: true, failures: [] });
  });
});
