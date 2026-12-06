// ci-lane: script-contract-node group=pr-visual-agent-distribution-routing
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

test('reverse trial analytics only classify the verified backend files', () => {
  const backend = [
    'apps/web/app/api/cron/daily-maintenance/route.ts',
    'apps/web/lib/billing/subscription-conversion.server.ts',
    'apps/web/lib/billing/trial-analytics.server.ts',
    'apps/web/lib/stripe/webhooks/post-activation.ts',
  ];
  assert.deepEqual(routeChangedFiles(backend), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const checkoutUi =
    'apps/web/components/features/onboarding/OnboardingChat.tsx';
  assert.deepEqual(routeChangedFiles([...backend, checkoutUi]), {
    shouldReview: true,
    routes: ['/start'],
    reason: 'ui-change',
    review_status: 'advisory',
  });

  const unknownUi = 'apps/web/lib/billing/CheckoutPreview.tsx';
  assert.deepEqual(routeChangedFiles([...backend, unknownUi]).missingCoverage, [
    { file: unknownUi, reason: 'unsupported-surface' },
  ]);
});
