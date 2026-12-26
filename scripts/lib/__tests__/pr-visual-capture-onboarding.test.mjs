import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  hasOnboardingCaptureState,
  prepareOnboardingCapture,
} from '../../../.github/scripts/pr-visual-capture-onboarding.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';

const reviewRoutes = [
  'address',
  'live',
  'music',
  'picker',
  'recovery',
  'waitlist-reserved',
].map(state => `/renders/onboarding/${state}`);

test('the picker fixture pins existing v5 copy without inventing a script variant', () => {
  const source = file =>
    readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
  const bank = source('apps/web/lib/chat/onboarding-script/script.ts');
  const copy = bank.match(/line\(\s*'get_artist',\s*'v5',\s*'([^']+)'/)?.[1];
  assert.equal(copy, 'Search Spotify for the act, then pick the matching row.');
  assert.ok(
    source('apps/web/lib/screen-cert/OnboardingRenderFixture.tsx').includes(
      `'${copy}'`
    )
  );
});

test('promotion evidence and script aggregation emit no markup and leaves onboarding capture intact', () => {
  const serverInputs = [
    'apps/web/lib/onboarding/promotion-gate.ts',
    'apps/web/lib/onboarding/script-aggregation.ts',
  ];
  assert.deepEqual(routeChangedFiles(serverInputs), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const rendered =
    'apps/web/components/features/onboarding/OnboardingShell.tsx';
  const capture = routeChangedFiles([rendered]);
  assert.equal(capture.shouldReview, true);
  assert.deepEqual(routeChangedFiles([...serverInputs, rendered]), capture);

  const unknown = 'apps/web/lib/onboarding/unknown-presentation.ts';
  assert.deepEqual(
    routeChangedFiles([...serverInputs, unknown]).missingCoverage,
    [{ file: unknown, reason: 'unsupported-surface' }]
  );
});

test('the presence-build tick is non-rendering and the chat page that polls it is not', () => {
  const route = 'apps/web/app/api/onboarding/presence-build/route.ts';
  assert.deepEqual(routeChangedFiles([route]), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  assert.deepEqual(
    routeChangedFiles([
      route,
      'apps/web/app/app/(shell)/chat/ChatPageClient.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
  const neighbor = 'apps/web/app/api/onboarding/presence-build/card.tsx';
  assert.deepEqual(routeChangedFiles([route, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('golden-path admission decisions are non-rendering and the waitlist page is not', () => {
  const files = [
    'apps/web/lib/waitlist/admission-evidence.server.ts',
    'apps/web/lib/waitlist/golden-path-admission.server.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/waitlist/AdmissionBanner.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('onboarding fixes capture real stateful surfaces, not a generic homepage', () => {
  for (const file of [
    'apps/web/components/features/onboarding/OnboardingShell.tsx',
    'apps/web/components/features/onboarding/OnboardingSessionBoundary.tsx',
    'apps/web/components/features/onboarding/OnboardingStepFrame.tsx',
    'apps/web/components/features/onboarding/OnboardingWhoStep.tsx',
    'apps/web/components/features/onboarding/onboardingWhoStepTurn.ts',
    'apps/web/components/features/onboarding/OnboardingSpotifyArtistPickerCard.tsx',
    'apps/web/components/features/onboarding/OnboardingToolStatusCards.tsx',
    'apps/web/components/features/onboarding/ChatProposeNextStepCard.tsx',
    'apps/web/components/features/onboarding/chatProposeNextStepCardModel.ts',
    'apps/web/components/features/waitlist/WaitlistOutcomeView.tsx',
    'apps/web/app/api/chat/onboarding-handler.ts',
    'apps/web/app/api/onboarding/conversation/route.ts',
    'apps/web/lib/chat/onboarding-script/classifier.ts',
    'apps/web/lib/chat/onboarding-script/respond.ts',
    'apps/web/lib/chat/onboarding-script/handle-confirm-turn.ts',
    'apps/web/components/features/onboarding/onboardingChatHelpers.ts',
    'apps/web/lib/onboarding/claimed-state.ts',
    'apps/web/lib/onboarding/conversation.server.ts',
    'apps/web/lib/chat/onboarding-script/script.ts',
    'apps/web/components/features/onboarding/OnboardingMusicStep.tsx',
    'apps/web/components/features/onboarding/OnboardingAddressStep.tsx',
    'apps/web/components/features/onboarding/onboardingAddressStepTurn.ts',
    'apps/web/components/features/onboarding/useOnboardingAddressStep.ts',
    'apps/web/components/features/onboarding/useOnboardingMusicStep.ts',
    'apps/web/lib/onboarding/handle-availability.ts',
  ]) {
    const result = routeChangedFiles([file]);
    assert.deepEqual(result.routes, reviewRoutes, file);
    assert.equal(result.missingCoverage, undefined, file);
  }
});

test('captures the waitlist outcome for signup receipt changes', () => {
  for (const file of [
    'apps/web/lib/auth/provision.ts',
    'apps/web/lib/auth/waitlist-access.ts',
  ]) {
    const result = routeChangedFiles([file]);
    assert.deepEqual(result.routes, ['/renders/onboarding/waitlist-reserved']);
    assert.equal(result.missingCoverage, undefined);
  }
});

test('captures the native completion route for Mac sign-in changes', () => {
  const result = routeChangedFiles([
    'apps/web/app/(auth)/auth/native-complete/page.tsx',
  ]);
  assert.deepEqual(result.routes, ['/auth/native-complete']);
  assert.equal(result.missingCoverage, undefined);
});

test('captures the Swift Mac handback while keeping the exchange API non-rendering', () => {
  const result = routeChangedFiles([
    'apps/web/app/(auth)/auth/macos/complete/page.tsx',
    'apps/web/app/(auth)/auth/native-return/page.tsx',
    'apps/web/app/api/auth/native/exchange/route.ts',
    'apps/web/lib/auth/routing-state.server.ts',
  ]);
  assert.deepEqual(result.routes, [
    '/auth/macos/complete',
    '/auth/native-return',
  ]);
  assert.deepEqual(
    routeChangedFiles(['apps/web/app/(auth)/auth/native-return/page.tsx'])
      .routes,
    ['/auth/native-return']
  );
  assert.equal(result.missingCoverage, undefined);
});

test('captures the actual onboarding checkout offer and requires rendered state proof', () => {
  const route = '/onboarding/checkout';
  const result = routeChangedFiles([
    'apps/web/app/onboarding/checkout/OnboardingCheckoutClient.tsx',
  ]);
  assert.deepEqual(result.routes, [route]);
  assert.equal(result.missingCoverage, undefined);
  const copy = routeChangedFiles([
    'apps/web/app/onboarding/checkout/checkout-copy.ts',
  ]);
  assert.deepEqual(copy.routes, [route]);
  assert.equal(copy.missingCoverage, undefined);
  assert.equal(hasOnboardingCaptureState(route, undefined), false);
  assert.equal(
    hasOnboardingCaptureState(route, {
      state: 'onboarding-checkout',
      presentationOnly: true,
    }),
    true
  );
});

test('the combined onboarding diff fits sixteen captures and preserves existing routes', () => {
  const result = routeChangedFiles([
    'apps/web/components/features/onboarding/OnboardingShell.tsx',
    'apps/web/components/features/onboarding/OnboardingChat.tsx',
    'apps/web/app/(dynamic)/start/page.tsx',
    'apps/web/styles/system-b-app.css',
    'apps/web/lib/screen-cert/OnboardingRenderFixture.tsx',
    'apps/web/app/(dynamic)/renders/onboarding/[surface]/page.tsx',
    'apps/web/lib/render-fixture-policy.ts',
  ]);
  assert.deepEqual(result.routes, [
    '/demo/showcase/public-profile',
    ...reviewRoutes,
    '/start',
    '/unavailable',
  ]);
  assert.equal(result.missingCoverage, undefined);
  const captures = result.routes.flatMap(route =>
    ['desktop', 'mobile'].map(viewport => ({
      route,
      viewport,
      path: `${route.replaceAll('/', '-')}-${viewport}.png`,
      status: 'captured',
      observed: {
        state: `onboarding-${route.split('/').at(-1)}`,
        presentationOnly: true,
      },
    }))
  );
  assert.equal(captures.length, 18);
  assert.deepEqual(
    validateCaptureManifest({ routes: result.routes, captures }),
    { ok: true, failures: [] }
  );
  for (const file of [
    'apps/web/lib/screen-cert/AppRenderSurface.tsx',
    'apps/web/lib/screen-cert/app-render-surfaces.ts',
  ])
    assert.deepEqual(routeChangedFiles([file]).routes, [
      '/renders/surfaces/chat-tool-result',
      '/renders/surfaces/home-survey',
      '/renders/surfaces/library-catalog',
      '/renders/surfaces/library-documents',
      '/renders/surfaces/library-work',
      '/renders/surfaces/metadata-agent',
      '/renders/surfaces/presence-connections',
      '/renders/surfaces/referral-link',
      '/renders/surfaces/settings-connectors',
      '/renders/surfaces/task-recording-takes',
    ]);
});

test('navigation and shared segmented controls render in populated Contacts', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/dashboard-nav/navigation-state.ts',
      'packages/ui/atoms/segment-control.tsx',
    ]).routes,
    ['/app/contacts']
  );
});

test('retained waitlist artist search routes to its own picker capture', () => {
  const route = '/renders/onboarding/waitlist-artist-search';
  const result = routeChangedFiles([
    'apps/web/components/features/waitlist/WaitlistSpotifySearch.tsx',
  ]);
  assert.deepEqual(result.routes, [route]);
  assert.equal(result.missingCoverage, undefined);
  assert.equal(hasOnboardingCaptureState(route, undefined), false);
  assert.equal(
    hasOnboardingCaptureState(route, {
      state: 'onboarding-waitlist-artist-search',
      presentationOnly: true,
    }),
    true
  );
});

test('unknown onboarding neighbours still fail closed', () => {
  const file = 'apps/web/components/features/onboarding/FutureStage.tsx';
  assert.deepEqual(routeChangedFiles([file]).missingCoverage, [
    { file, reason: 'unsupported-surface' },
  ]);
});

function capturePage({ missing = '', stale = false, query = '' } = {}) {
  const locator = path => ({
    viewportSize: () => ({ width: 1440, height: 900 }),
    first: () => locator(path),
    getAttribute: async () => 'ready',
    getByRole: (role, options) => locator(`${path}/${role}:${options?.name}`),
    getByTestId: id => locator(`${path}/${id}`),
    getByText: text => locator(`${path}/${text}`),
    waitFor: async () => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
    },
    inputValue: async () => query,
    fill: async () => {},
    count: async () => (stale ? 1 : 0),
  });
  return locator('page');
}

test('captures require the actual state and reject stale selectable artists', async () => {
  for (const route of reviewRoutes) {
    const observed = await prepareOnboardingCapture(capturePage(), route);
    assert.equal(hasOnboardingCaptureState(route, observed), true);
    assert.equal(hasOnboardingCaptureState(route, undefined), false);
    assert.equal(
      hasOnboardingCaptureState(route, {
        state: 'generic-homepage',
        presentationOnly: true,
      }),
      false
    );
  }
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ query: 'music' }),
      '/renders/onboarding/picker'
    ),
    /Category became/
  );
  const recovery = '/renders/onboarding/recovery';
  for (const missing of [
    'Let’s pick up where you left off',
    'We couldn’t load your last step',
    'Try Again',
    'Start Over',
  ]) {
    await assert.rejects(
      prepareOnboardingCapture(capturePage({ missing }), recovery),
      { message: 'Missing ' + missing }
    );
  }
  await assert.rejects(
    prepareOnboardingCapture(capturePage({ stale: true }), recovery),
    /unverified account actions/
  );
  for (const missing of [
    'Your address is saved',
    'jov.ie/alexrivers',
    'Check Again',
    'Sign Out',
  ]) {
    await assert.rejects(
      prepareOnboardingCapture(
        capturePage({ missing }),
        '/renders/onboarding/waitlist-reserved'
      ),
      { message: 'Missing ' + missing }
    );
  }
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ stale: true }),
      '/renders/onboarding/picker'
    ),
    /remained selectable/
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ missing: 'Release 1' }),
      '/renders/onboarding/music'
    ),
    /Missing Release 1/
  );
});
