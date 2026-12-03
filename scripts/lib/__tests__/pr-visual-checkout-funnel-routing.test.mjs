import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('checkout funnel measurement modules are non-rendering', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/onboarding/checkout/page.tsx',
      'apps/web/lib/analytics/billing-funnel.server.ts',
      'apps/web/lib/analytics/billing-funnel.ts',
      'apps/web/lib/onboarding/upgrade-offer.ts',
      'apps/web/lib/ovie/company-state-funnel.ts',
      'apps/web/lib/ovie/company-state.server.ts',
      'apps/web/lib/ovie/company-state.ts',
      'apps/web/lib/server-analytics-allowlist.ts',
      'apps/web/lib/server-analytics.ts',
    ]),
    {
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    }
  );
});
