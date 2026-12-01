import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  hasOnboardingCaptureState,
  installOnboardingCapture,
  ONBOARDING_INTAKE_CAPTURE_ROUTE,
  ONBOARDING_RESTORED_CAPTURE_ROUTE,
  prepareOnboardingCapture,
} from '../../../.github/scripts/pr-visual-capture-onboarding.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';
import { capturePage } from './helpers/onboarding-capture-page.mjs';

const reviewRoutes = ['picker', 'recovery', 'waitlist-reserved'].map(
  state => `/renders/onboarding/${state}`
);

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

test('onboarding fixes capture real stateful surfaces, not a generic homepage', () => {
  for (const file of [
    'apps/web/components/features/onboarding/OnboardingShell.tsx',
    'apps/web/components/features/onboarding/OnboardingShell.recovery.stories.tsx',
    'apps/web/components/features/onboarding/OnboardingSessionHeader.module.css',
    'apps/web/components/features/onboarding/OnboardingSessionBoundary.tsx',
    'apps/web/components/features/onboarding/OnboardingSpotifyArtistPickerCard.tsx',
    'apps/web/components/features/waitlist/WaitlistOutcomeView.tsx',
    'apps/web/app/api/onboarding/conversation/route.ts',
    'apps/web/lib/chat/onboarding-script/classifier.ts',
    'apps/web/lib/queries/useArtistSearchQuery.ts',
    'apps/web/lib/queries/useUnifiedArtistSearchQuery.ts',
  ]) {
    const result = routeChangedFiles([file]);
    assert.deepEqual(result.routes, reviewRoutes, file);
    assert.equal(result.missingCoverage, undefined, file);
  }
});

test('the combined onboarding diff fits twelve captures and preserves existing routes', () => {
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
    '/',
    '/demo/showcase/public-profile',
    ...reviewRoutes,
    '/start',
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
  assert.equal(captures.length, 12);
  assert.deepEqual(
    validateCaptureManifest({ routes: result.routes, captures }),
    { ok: true, failures: [] }
  );
  for (const file of [
    'apps/web/lib/screen-cert/AppRenderSurface.tsx',
    'apps/web/lib/screen-cert/app-render-surfaces.ts',
  ])
    assert.deepEqual(routeChangedFiles([file]).routes, [
      '/renders/surfaces/home-survey',
      '/renders/surfaces/library-catalog',
      '/renders/surfaces/library-work',
      '/renders/surfaces/metadata-agent',
      '/renders/surfaces/presence-connections',
      '/renders/surfaces/referral-link',
      '/renders/surfaces/settings-connectors',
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

test('follow-up captures preserve public identity and separate intake from confirmed catalog within twelve images', () => {
  const intake = 'apps/web/components/features/waitlist/WaitlistIntakeChat.tsx';
  const catalog = 'apps/web/lib/screen-cert/onboarding-confirmed-profile.ts';
  assert.deepEqual(routeChangedFiles([intake]).routes, [
    ONBOARDING_INTAKE_CAPTURE_ROUTE,
  ]);
  assert.deepEqual(routeChangedFiles([catalog]).routes, [
    ONBOARDING_RESTORED_CAPTURE_ROUTE,
  ]);
  for (const name of [
    'OnboardingProfilePeekStrip.tsx',
    'OnboardingProfilePreviewDrawer.tsx',
    'OnboardingProfileRail.module.css',
    'onboarding-profile-preview.ts',
  ])
    assert.deepEqual(
      routeChangedFiles([`apps/web/components/features/onboarding/${name}`])
        .routes,
      [ONBOARDING_RESTORED_CAPTURE_ROUTE]
    );
  const result = routeChangedFiles([
    intake,
    catalog,
    'apps/web/components/features/onboarding/OnboardingShell.recovery.stories.tsx',
    'apps/web/components/features/onboarding/OnboardingProfileRail.module.css',
    'apps/web/lib/screen-cert/OnboardingRenderFixture.tsx',
    'apps/web/app/(dynamic)/renders/onboarding/[surface]/page.tsx',
    'apps/web/components/features/profile/ProfileIdentityHeader.tsx',
  ]);
  assert.equal(result.missingCoverage, undefined);
  assert.deepEqual(
    result.routes,
    [
      '/demo/showcase/public-profile',
      ...reviewRoutes,
      ONBOARDING_INTAKE_CAPTURE_ROUTE,
      ONBOARDING_RESTORED_CAPTURE_ROUTE,
    ].sort()
  );
  assert.equal(result.routes.length * 2, 12);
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
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ activeStep: 'claim' }),
      '/renders/onboarding/picker'
    ),
    /did not represent the find step/
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ missing: 'Open Jovie' }),
      '/renders/onboarding/recovery'
    ),
    /Missing Open Jovie/
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ missing: 'Your handle is reserved.' }),
      '/renders/onboarding/waitlist-reserved'
    ),
    /Missing Your handle is reserved/
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ stale: true }),
      '/renders/onboarding/picker'
    ),
    /remained selectable/
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ missing: 'system-b-onboarding-preview-column' }),
      '/renders/onboarding/picker'
    ),
    /Missing system-b-onboarding-preview-column/
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ previewWidth: 0 }),
      '/renders/onboarding/picker'
    ),
    /did not reserve its preview column/
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ profileMounted: true }),
      '/renders/onboarding/picker'
    ),
    /showed a claimed profile/
  );
});

test('automatic intake capture completes the real questions and stops before its first POST', async () => {
  const page = capturePage();
  const observed = await prepareOnboardingCapture(
    page,
    ONBOARDING_INTAKE_CAPTURE_ROUTE
  );
  assert.equal(observed.intakeEvidence, 'before-first-save');
  assert.equal(
    hasOnboardingCaptureState(ONBOARDING_INTAKE_CAPTURE_ROUTE, observed),
    true
  );
  assert.equal(
    hasOnboardingCaptureState(ONBOARDING_INTAKE_CAPTURE_ROUTE, {
      state: 'onboarding-intake-retry',
      presentationOnly: true,
    }),
    false
  );
  assert.deepEqual(
    page.actions.filter(action => action.fill).map(action => action.fill),
    [
      'artist',
      'https://instagram.com/artist',
      'A new single rollout',
      'Keeping assets organized',
      'Reach more listeners',
    ]
  );
  assert.equal(
    page.actions.filter(action => action.click?.endsWith('button:Skip')).length,
    2
  );
  assert.equal(
    page.actions.some(action => action.click?.includes('Save request')),
    false
  );
  const routes = new Map();
  await installOnboardingCapture(
    { route: async (url, handler) => routes.set(url, handler) },
    ONBOARDING_INTAKE_CAPTURE_ROUTE
  );
  let aborted = false;
  await routes.get('**/api/onboarding/intake')({
    abort: async () => {
      aborted = true;
    },
  });
  assert.equal(aborted, true, 'Automatic capture cannot write an intake');
  assert.deepEqual(
    page.actions.filter(action => action.key).map(action => action.key),
    ['Home', 'End']
  );
  assert.equal(observed.intakeLayoutVerified, true);
});

test('intake capture rejects document growth, unbounded messages, and clipped save controls', async () => {
  for (const options of [
    { viewportFits: false },
    { conversationScrolls: false },
    { clipped: 'Request Access' },
    { clipped: 'What would make Jovie' },
    { clipped: 'Save request' },
  ])
    await assert.rejects(
      prepareOnboardingCapture(
        capturePage(options),
        ONBOARDING_INTAKE_CAPTURE_ROUTE
      ),
      /viewport|bounded scroll area/
    );
});

test('expanded profile capture rejects thumbnail width, clipped titles, and unreachable listening', async () => {
  for (const options of [
    { profileFillsWidth: false },
    { titleFits: false },
    { clipped: 'Listen now' },
  ])
    await assert.rejects(
      prepareOnboardingCapture(
        capturePage({ width: 390, previewState: 'ready', ...options }),
        ONBOARDING_RESTORED_CAPTURE_ROUTE
      ),
      /thumbnail width|clipped/
    );
});

test('confirmed profile proof requires decoded catalog artwork in the side rail or settled drawer', async () => {
  const desktop = await prepareOnboardingCapture(
    capturePage({ previewState: 'ready' }),
    ONBOARDING_RESTORED_CAPTURE_ROUTE
  );
  assert.equal(desktop.profileEvidence, 'catalog-artwork-decoded');
  assert.equal(desktop.largeTextVerified, true);
  assert.equal(
    hasOnboardingCaptureState(ONBOARDING_RESTORED_CAPTURE_ROUTE, desktop),
    true
  );
  const mobile = await prepareOnboardingCapture(
    capturePage({ width: 390, previewState: 'ready' }),
    ONBOARDING_RESTORED_CAPTURE_ROUTE
  );
  assert.equal(mobile.profileEvidence, 'expanded-catalog-artwork-decoded');
  assert.equal(mobile.largeTextVerified, false);
  assert.equal(
    hasOnboardingCaptureState(ONBOARDING_RESTORED_CAPTURE_ROUTE, mobile),
    true
  );
  assert.equal(
    hasOnboardingCaptureState(ONBOARDING_RESTORED_CAPTURE_ROUTE, {
      state: 'onboarding-restored',
      presentationOnly: true,
    }),
    false
  );
  assert.equal(
    hasOnboardingCaptureState(ONBOARDING_RESTORED_CAPTURE_ROUTE, {
      state: 'onboarding-restored',
      presentationOnly: true,
      profileEvidence: 'identity-only',
    }),
    false
  );
  assert.equal(
    hasOnboardingCaptureState(ONBOARDING_RESTORED_CAPTURE_ROUTE, {
      state: 'onboarding-restored',
      presentationOnly: true,
      profileEvidence: 'catalog-artwork-decoded',
      largeTextVerified: false,
    }),
    false
  );
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ width: 390, previewState: 'ready', phase: 'opening' }),
      ONBOARDING_RESTORED_CAPTURE_ROUTE
    ),
    /has not settled/
  );
  const largeText = await prepareOnboardingCapture(
    capturePage({ width: 1440, previewState: 'ready', peekVisible: true }),
    ONBOARDING_RESTORED_CAPTURE_ROUTE
  );
  assert.equal(largeText.profileEvidence, 'expanded-catalog-artwork-decoded');
  for (const width of [390, 1440]) {
    await assert.rejects(
      prepareOnboardingCapture(
        capturePage({ width, previewState: 'ready', clearDraftOnClose: true }),
        ONBOARDING_RESTORED_CAPTURE_ROUTE
      ),
      /changed the composer draft/
    );
    await assert.rejects(
      prepareOnboardingCapture(
        capturePage({ width, previewState: 'ready', focusReturned: false }),
        ONBOARDING_RESTORED_CAPTURE_ROUTE
      ),
      /return focus/
    );
  }
  for (const options of [{ catalog: '0' }, { decoded: false }])
    await assert.rejects(
      prepareOnboardingCapture(
        capturePage({ ...options, previewState: 'ready' }),
        ONBOARDING_RESTORED_CAPTURE_ROUTE
      ),
      /catalog/
    );
});

test('catalog capture serves the existing WebP for the exact fixture URL', async () => {
  const routes = new Map();
  await installOnboardingCapture(
    { route: async (url, handler) => routes.set(url, handler) },
    ONBOARDING_RESTORED_CAPTURE_ROUTE
  );
  const artworkUrl =
    'https://onboarding-fixture.public.blob.vercel-storage.com/take-me-over-remix.webp';
  /** @type {Array<{contentType?: string, path?: string, json?: object}>} */
  const responses = [];
  await routes.get(artworkUrl)({
    fulfill: async value => {
      responses.push(value);
    },
  });
  const artwork = responses.shift();
  assert.ok(artwork);
  assert.equal(artwork.contentType, 'image/webp');
  assert.ok(artwork.path);
  const bytes = readFileSync(artwork.path);
  assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
  assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
  assert.ok(
    readFileSync(
      new URL(
        '../../../apps/web/lib/screen-cert/onboarding-confirmed-profile.ts',
        import.meta.url
      ),
      'utf8'
    ).includes(artworkUrl)
  );
  await routes.get('**/api/handle/check?handle=timwhite')({
    fulfill: async value => {
      responses.push(value);
    },
  });
  const handle = responses.shift();
  assert.ok(handle);
  assert.deepEqual(handle.json, { available: true, handle: 'timwhite' });
});
