export const ONBOARDING_CAPTURE_ROUTES = [
  'picker',
  'recovery',
  'waitlist-reserved',
].map(state => `/renders/onboarding/${state}`);

const COMPONENTS = new Set([
  'OnboardingShell',
  'OnboardingSessionBoundary',
  'OnboardingProfileRail',
  'OnboardingSpotifyArtistPickerCard',
  'OnboardingStartStepRail',
  'OnboardingToolField',
  'onboarding-shell-types',
  'onboardingStartSteps',
  'WaitlistOutcomeView',
  'WaitlistSuccessView',
]);
const DEPENDENCIES = new Set([
  'apps/web/app/api/onboarding/conversation/route.ts',
  'apps/web/lib/queries/useArtistSearchQuery.ts',
  'apps/web/lib/screen-cert/OnboardingRenderFixture.tsx',
  'apps/web/app/(dynamic)/renders/onboarding/[surface]/page.tsx',
  'apps/web/lib/render-fixture-policy.ts',
  ...['artist-search-turn', 'classifier', 'engine', 'route'].map(
    name => `apps/web/lib/chat/onboarding-script/${name}.ts`
  ),
]);

/** Runtime dependencies map to rendered outcomes; unit tests certify their execution. */
export function onboardingCaptureRoutes(file) {
  const component =
    /^apps\/web\/components\/features\/(?:onboarding|waitlist)\/([^/]+?)(?:\.stories)?\.tsx?$/.exec(
      file
    );
  if (DEPENDENCIES.has(file) || (component && COMPONENTS.has(component[1])))
    return ONBOARDING_CAPTURE_ROUTES;
  if (
    file ===
      'apps/web/components/features/dashboard/dashboard-nav/navigation-state.ts' ||
    /^packages\/ui\/atoms\/segment-control(?:\.stories)?\.tsx$/.test(file)
  )
    return ['/app/contacts'];
  return null;
}

export async function installOnboardingCapture(page, route) {
  if (!ONBOARDING_CAPTURE_ROUTES.includes(route)) return;
  await page.route('**/api/auth/get-session*', request =>
    request.fulfill({
      json: {
        user: {
          id: 'render-user',
          name: 'Alex Rivers',
          email: 'artist@example.com',
          emailVerified: true,
        },
        session: {
          id: 'render-session',
          userId: 'render-user',
          expiresAt: '2099-01-01T00:00:00.000Z',
        },
      },
    })
  );
  // Invalid history exercises the real fail-closed boundary, without suppressing runtime errors.
  await page.route('**/api/onboarding/conversation', request =>
    request.fulfill({ json: {} })
  );
  await page.route('**/api/spotify/search?*', request => {
    if (new URL(request.request().url()).searchParams.get('q') === 'Alex New')
      return new Promise(() => {});
    return request.fulfill({
      json: [
        {
          id: 'alex-rivers',
          name: 'Alex Rivers',
          followers: 12300,
          popularity: 40,
        },
        {
          id: 'alex-rivera',
          name: 'Alex Rivera',
          followers: 4200,
          popularity: 30,
        },
      ],
    });
  });
}

export async function prepareOnboardingCapture(page, route, timeout = 30_000) {
  if (!ONBOARDING_CAPTURE_ROUTES.includes(route)) return null;
  const state = `onboarding-${route.split('/').at(-1)}`;
  await page.getByTestId(state).waitFor({ state: 'visible', timeout });
  const visible = locator => locator.waitFor({ state: 'visible', timeout });
  if (state.includes('picker')) {
    const field = page.getByRole('textbox', { name: 'Search Spotify artists' });
    await visible(field);
    if (await field.inputValue())
      throw new Error('Category became an artist query');
    await field.fill('Alex');
    await visible(page.getByRole('button', { name: /Alex Rivers.*Use/ }));
    await field.fill('Alex New');
    await visible(page.getByText('Searching Spotify', { exact: true }));
    if (await page.getByRole('button', { name: /Alex Rivers.*Use/ }).count())
      throw new Error('Previous-query artist remained selectable');
    await field.fill('Alex');
    await visible(page.getByRole('button', { name: /Alex Rivers.*Use/ }));
  } else if (state.endsWith('recovery')) {
    await visible(
      page.getByRole('heading', {
        name: 'Your conversation could not be restored.',
      })
    );
    for (const name of ['Try Again', 'Log Out'])
      await visible(page.getByRole('button', { name }));
    await visible(page.getByRole('link', { name: 'Open Jovie' }));
  } else if (state.includes('waitlist')) {
    await visible(
      page.getByRole('heading', {
        name: 'Your handle is reserved. You’re on the waitlist.',
        exact: true,
      })
    );
  }
  if (state.includes('picker')) {
    const preview = page.getByTestId(
      page.viewportSize().width < 1024
        ? 'onboarding-profile-peek-strip'
        : 'onboarding-profile-rail'
    );
    await visible(preview);
    await visible(preview.getByText('Alex Rivers', { exact: true }).first());
    if (
      page.viewportSize().width >= 1024 &&
      (await preview.getAttribute('data-preview-state')) !== 'ready'
    )
      throw new Error('Profile rail did not contain an artist');
    await visible(page.getByRole('textbox', { name: 'Chat Message Input' }));
  }
  return { state, presentationOnly: true };
}

export function hasOnboardingCaptureState(route, observed) {
  return (
    !ONBOARDING_CAPTURE_ROUTES.includes(route) ||
    (observed?.state === `onboarding-${route.split('/').at(-1)}` &&
      observed.presentationOnly === true)
  );
}
