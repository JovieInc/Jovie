import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('demo Work list surface route', () => {
  it.each([
    'apps/web/components/features/demo/DemoReleasesExperience.tsx',
    'apps/web/components/features/demo/mock-release-data.ts',
    'apps/web/components/features/release/ActionDial.tsx',
    'apps/web/lib/dial/dial-layout.ts',
  ])('captures the releases showcase for %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain('/demo/showcase/releases');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});
