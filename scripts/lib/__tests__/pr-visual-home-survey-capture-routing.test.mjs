import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-review.mjs';

const HOME_SURVEY = '/renders/surfaces/home-survey';

describe('home-survey app fixture routing', () => {
  it.each([
    'apps/web/components/features/opportunity-inbox/HomeSetupComplete.tsx',
    'apps/web/components/features/opportunity-inbox/OpportunityInboxEmptyState.tsx',
    'apps/web/components/features/opportunity-inbox/useHomeSetup.ts',
    'apps/web/components/features/dashboard/organisms/LiquidGlassMenu.tsx',
  ])('routes %s to the home-survey surface', file => {
    const routing = routeChangedFiles([file]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([HOME_SURVEY]);
  });
});
