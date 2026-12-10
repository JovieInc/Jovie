import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('checkout funnel measurement modules are non-rendering', () => {
  assert.deepEqual(
    routeChangedFiles([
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

test('checkout page changes require checkout evidence even with a measurement change', () => {
  const result = routeChangedFiles([
    'apps/web/app/onboarding/checkout/page.tsx',
    'apps/web/lib/analytics/billing-funnel.server.ts',
  ]);
  assert.equal(result.shouldReview, true);
  assert.deepEqual(result.routes, ['/onboarding/checkout']);
});

test('captures the release matrix, notices and contextual upgrade states', () => {
  const root =
    'apps/web/components/features/dashboard/organisms/release-provider-matrix/';
  for (const [filename, story] of [
    ['ReleaseProviderMatrix.tsx', 'releaseprovidermatrix--dense'],
    [
      'ReleaseProviderMatrixNotices.tsx',
      'connectedreleaseemptystate-states--partial-import-progress',
    ],
    [
      'ReleaseProviderMatrixNotices.states.stories.tsx',
      'connectedreleaseemptystate-states--partial-import-progress',
    ],
    [
      'SmartLinkGateBanner.tsx',
      'smartlinkgatebanner-states--permission-denied-unreleased-on-free-plan',
    ],
    [
      'SmartLinkGateBanner.states.stories.tsx',
      'smartlinkgatebanner-states--permission-denied-unreleased-on-free-plan',
    ],
  ]) {
    const result = routeChangedFiles([root + filename]);
    assert.equal(result.missingCoverage, undefined);
    assert.ok(
      result.routes.some(route => route.includes(`${story}&viewMode=story`))
    );
  }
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

test('tip checkout API and Pay view require public profile and card checkout captures', () => {
  for (const file of [
    'apps/web/app/api/tips/create-checkout/route.ts',
    'apps/web/components/features/profile/views/PayView.tsx',
    'apps/web/components/features/profile/views/PayView.stories.tsx',
  ]) {
    const routing = routeChangedFiles([file]);
    assert.equal(routing.shouldReview, true);
    assert.deepEqual(routing.routes, [
      '/demo/showcase/public-profile',
      '/iframe.html?id=profile-payview--card-checkout-available&viewMode=story',
    ]);
    assert.equal(routing.missingCoverage, undefined);
  }
});
