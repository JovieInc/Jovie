import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  routeChangedFiles,
  validateCaptureManifest,
} from '../../../.github/scripts/pr-visual-review.mjs';

describe('rendered visual evidence', () => {
  it('accepts more than seven fully captured surfaces and rejects unplanned evidence', () => {
    const routes = Array.from(
      { length: 11 },
      (_, index) => `/surface-${index}`
    );
    const viewports = { desktop: {}, mobile: {} };
    const captures = routes.flatMap(route =>
      Object.keys(viewports).map(viewport => ({
        route,
        viewport,
        status: 'captured',
        path: `${viewport}${route}.png`,
      }))
    );
    expect(validateCaptureManifest({ routes, viewports, captures }).ok).toBe(
      true
    );
    const wrongRoute = { ...captures[0], route: '/unplanned' };
    const result = validateCaptureManifest({
      routes,
      viewports,
      captures: [wrongRoute, ...captures.slice(1)],
    });
    expect(result.failures).toContain('unexpected capture /unplanned::desktop');
    expect(result.failures).toContain('missing capture /surface-0::desktop');
  });

  it('requires observed Storybook identity for changed components without an app route', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/home/HeroSpotifyResults.tsx',
      'apps/web/components/features/home/HeroSpotifyResults.stories.tsx',
    ]);
    const id = 'marketing-sections-herospotifyresults--results';
    const route = `/iframe.html?id=${id}&viewMode=story`;
    expect(routing.routes).toEqual([route]);
    expect(routing.missingCoverage).toBeUndefined();

    const captures = ['desktop', 'mobile'].map(viewport => ({
      route,
      viewport,
      status: 'captured',
      path: `${viewport}.png`,
      observed: { storyId: id },
    }));
    expect(validateCaptureManifest({ ...routing, captures }).ok).toBe(true);
    captures[0].observed.storyId = 'other-story';
    expect(
      validateCaptureManifest({ ...routing, captures }).failures
    ).toContain(`missing observed story ${route}::desktop`);
  });
});

describe('footer interaction proof follows the theme switching flag', () => {
  it('runs the footer theme-control proof only for theme-switching builds', () => {
    const capture = readFileSync(
      '.github/scripts/pr-visual-review-capture.mjs',
      'utf8'
    );
    const footer = readFileSync(
      '.github/scripts/pr-visual-capture-footer.mjs',
      'utf8'
    );
    expect(capture).toContain('await runFooterInteractionProof(');
    expect(footer).toContain(
      'if (!isThemeSwitchingBuild(process.env)) return;'
    );
    expect(footer).toContain("return flag === '1' || flag === 'true';");
    expect(footer).toContain('NEXT_PUBLIC_FEATURE_THEME_SWITCHING');
  });
});
