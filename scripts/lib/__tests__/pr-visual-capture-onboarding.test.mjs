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
      '/renders/surfaces/library-catalog',
      '/renders/surfaces/library-work',
      '/renders/surfaces/metadata-agent',
      '/renders/surfaces/presence-connections',
      '/renders/surfaces/referral-link',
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

test('unknown onboarding neighbours still fail closed', () => {
  const file = 'apps/web/components/features/onboarding/FutureStage.tsx';
  assert.deepEqual(routeChangedFiles([file]).missingCoverage, [
    { file, reason: 'unsupported-surface' },
  ]);
});

function capturePage({
  missing = '',
  stale = false,
  query = '',
  width = 1440,
  catalog = '1',
  decoded = true,
  previewState = 'empty',
  activeStep,
  phase = 'open',
  peekVisible,
  profileMounted = previewState === 'ready',
  previewWidth = 380,
  clearDraftOnClose = false,
} = {}) {
  const actions = [];
  let value = query;
  let fontSize = '';
  let drawerPhase = phase;
  const locator = path => ({
    actions,
    viewportSize: () => ({ width, height: 900 }),
    first: () => locator(path),
    locator: selector => locator(`${path}/${selector}`),
    getAttribute: async name =>
      name === 'data-catalog-releases' ? catalog : previewState,
    getByRole: (role, options) => locator(`${path}/${role}:${options?.name}`),
    getByTestId: id => locator(`${path}/${id}`),
    getByText: text => locator(`${path}/${text}`),
    waitFor: async () => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
      if (path.includes('/onboarding-profile-rail') && !profileMounted)
        throw new Error('Unconfirmed profile rail is not mounted');
      const expectedStep = path.match(/data-active-step="([^"]+)"/)?.[1];
      if (
        expectedStep &&
        expectedStep !==
          (activeStep ?? (previewState === 'ready' ? 'claim' : 'find'))
      )
        throw new Error(
          `Onboarding fixture did not represent the ${expectedStep} step`
        );
      if (path.includes('data-rail-phase="open"') && drawerPhase !== 'open')
        throw new Error('Profile drawer has not settled');
      if (path.includes('data-rail-phase="closed"') && drawerPhase !== 'closed')
        throw new Error('Profile drawer did not close');
    },
    inputValue: async () => value,
    fill: async next => {
      value = next;
      actions.push({ fill: next });
    },
    click: async () => {
      actions.push({ click: path });
      if (path.includes('Open Profile Preview')) drawerPhase = phase;
    },
    isEnabled: async () => true,
    boundingBox: async () => ({ width: previewWidth, height: 900 }),
    isVisible: async () =>
      path.includes('Open Profile Preview')
        ? (peekVisible ?? (width < 1024 || fontSize === '32px'))
        : true,
    count: async () =>
      path.includes('onboarding-profile-rail') ||
      path.includes('onboarding-profile-peek-strip')
        ? Number(profileMounted)
        : Number(stale),
    evaluate: async callback =>
      callback({
        decode: async () => {},
        complete: true,
        naturalWidth: decoded ? 640 : 0,
      }),
  });
  return {
    ...locator('page'),
    keyboard: {
      press: async key => {
        actions.push({ key });
        if (key === 'Escape') drawerPhase = 'closed';
        if (clearDraftOnClose) value = '';
      },
    },
    evaluate: async (_callback, next) => {
      if (next === undefined) return fontSize;
      fontSize = next;
      actions.push({ fontSize });
    },
  };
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
  await assert.rejects(
    prepareOnboardingCapture(
      capturePage({ previewState: 'ready', clearDraftOnClose: true }),
      ONBOARDING_RESTORED_CAPTURE_ROUTE
    ),
    /changed the composer draft/
  );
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
  let fulfilled;
  await routes.get(artworkUrl)({
    fulfill: async value => {
      fulfilled = value;
    },
  });
  assert.equal(fulfilled.contentType, 'image/webp');
  const bytes = readFileSync(fulfilled.path);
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
      fulfilled = value;
    },
  });
  assert.deepEqual(fulfilled.json, { available: true, handle: 'timwhite' });
});
