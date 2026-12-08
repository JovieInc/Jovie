import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const AUDIENCE = '/renders/surfaces/settings-audience';

describe('settings audience PR visual routing', () => {
  it.each([
    [
      'apps/web/components/features/dashboard/organisms/SettingsAdPixelsSection.tsx',
      AUDIENCE,
    ],
    [
      'apps/web/components/features/dashboard/organisms/SettingsAdPixelsPlatforms.tsx',
      AUDIENCE,
    ],
    [
      'apps/web/components/features/dashboard/organisms/useSettingsAdPixelsAccess.ts',
      AUDIENCE,
    ],
    ['apps/web/lib/screen-cert/SettingsAudienceRenderFixture.tsx', AUDIENCE],
  ])('captures %s at %s', (file, route) => {
    const routing = routeChangedFiles([file]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([route]);
  });

  it('captures the audience pixels change set with no missing coverage', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/dashboard/organisms/SettingsAdPixelsPlatforms.stories.tsx',
      'apps/web/components/features/dashboard/organisms/SettingsAdPixelsPlatforms.tsx',
      'apps/web/components/features/dashboard/organisms/SettingsAdPixelsSection.tsx',
      'apps/web/components/features/dashboard/organisms/useSettingsAdPixelsAccess.ts',
      'apps/web/components/molecules/settings/SettingsPlanGateLabel.tsx',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([AUDIENCE]);
  });
});
