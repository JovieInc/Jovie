// Retargeting ad creatives: rendered to image files for ad platforms, never an app screen
// JOV-17675: retargeting ad creatives render to PNG/SVG files for ad platforms,
// never into an app screen. render.test.ts certifies all four sizes by pixel
// (lint, safe zones, nothing drawn over the subject); the PR carries renders.
export const RETARGETING_CREATIVE_FILES = new Set([
  'apps/web/lib/retargeting/claim-creatives.ts',
  'apps/web/lib/retargeting/layouts.ts',
  'apps/web/lib/retargeting/package/__fixtures__/heroes.ts',
  'apps/web/lib/retargeting/package/__snapshots__/render.test.ts.snap',
  'apps/web/lib/retargeting/package/creative.tsx',
  'apps/web/lib/retargeting/package/geometry.ts',
  'apps/web/lib/retargeting/package/index.ts',
  'apps/web/lib/retargeting/package/plan.ts',
  'apps/web/lib/retargeting/package/render.tsx',
]);
