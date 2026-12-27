export const ONBOARDING_CAPTURE_ROUTES = [
  'address',
  'live',
  'music',
  'picker',
  'recovery',
  'waitlist-reserved',
].map(state => `/renders/onboarding/${state}`);

export const ONBOARDING_CHECKOUT_CAPTURE_ROUTE = '/onboarding/checkout';
const MAC_SIGNIN_HANDBACK_CAPTURE_ROUTE = '/auth/macos/complete';
const MAC_SIGNIN_HANDBACK_RECOVERY = 'mac-signin-handback-recovery';
const MAC_SIGNIN_HANDBACK_FILE =
  'apps/web/app/(auth)/auth/macos/complete/page.tsx';

const CHECKOUT_FILES = new Set(
  [
    'OnboardingCheckoutClient.tsx',
    'checkout-copy.ts',
    'OnboardingCheckoutColumn.tsx',
    'OnboardingCheckoutFrame.tsx',
  ].map(name => `apps/web/app/onboarding/checkout/${name}`)
);

const WAITLIST_SEARCH_ROUTE = '/renders/onboarding/waitlist-artist-search';
const WAITLIST_SEARCH_FILE =
  /^apps\/web\/components\/features\/waitlist\/WaitlistSpotifySearch(?:\.stories)?\.tsx$/;

const WAITLIST_RECEIPT_ROUTE = '/renders/onboarding/waitlist-reserved';
const WAITLIST_RECEIPT_FILES = new Set([
  'apps/web/lib/auth/provision.ts',
  'apps/web/lib/auth/waitlist-access.ts',
]);

function isOnboardingCaptureRoute(route) {
  return (
    route === ONBOARDING_CHECKOUT_CAPTURE_ROUTE ||
    route === WAITLIST_SEARCH_ROUTE ||
    ONBOARDING_CAPTURE_ROUTES.includes(route)
  );
}

const COMPONENTS = new Set([
  'OnboardingShell',
  'OnboardingSessionBoundary',
  'OnboardingProfileRail',
  'OnboardingSpotifyArtistPickerCard',
  // JOV-17962: deleted with the chat box; a deletion still photographs /start.
  'OnboardingStartStepRail',
  // JOV-17962: step 1 and the frame every setup step sits in.
  'OnboardingStepFrame',
  'OnboardingWhoStep',
  // JOV-17962: step 2, the artist's own covers.
  'OnboardingMusicStep',
  'onboardingMusicStepTurn',
  'useOnboardingMusicStep',
  // JOV-17962: step 3, the address.
  'OnboardingAddressStep',
  'onboardingAddressStepTurn',
  'useOnboardingAddressStep',
  // JOV-17962: step 4, the finished page.
  'OnboardingLiveStep',
  'onboardingChatTransport',
  'onboardingChatTurnState',
  'onboardingWhoStepTurn',
  'OnboardingToolField',
  'OnboardingToolStatusCards',
  // ONB-70: Keep→auth card spacing (enrichment densify + auth-anchor stack)
  'ChatProposeNextStepCard',
  'chatProposeNextStepCardModel',
  // JOV-17919: signed-in intake link box inside the waitlist card.
  'OnboardingIntakeLinkForm',
  'onboarding-shell-types',
  'onboardingStartSteps',
  'WaitlistOutcomeView',
  'WaitlistSuccessView',
]);
const DEPENDENCIES = new Set([
  'apps/web/app/api/chat/onboarding-handler.ts',
  'apps/web/app/api/onboarding/conversation/route.ts',
  'apps/web/components/features/onboarding/onboardingChatHelpers.ts',
  'apps/web/lib/onboarding/claimed-state.ts',
  'apps/web/lib/onboarding/claim-waitlist-receipt.ts',
  'apps/web/lib/onboarding/post-keep-enrichment-notes.ts',
  'apps/web/lib/chat/tools/forget-spotify-artist.ts',
  'apps/web/lib/chat/tools/onboarding-tool-impls.ts',
  'apps/web/lib/onboarding/conversation.server.ts',
  'apps/web/lib/queries/useArtistSearchQuery.ts',
  'apps/web/lib/onboarding/handle-availability.ts',
  'apps/web/lib/screen-cert/OnboardingRenderFixture.tsx',
  'apps/web/app/(dynamic)/renders/onboarding/[surface]/page.tsx',
  'apps/web/lib/render-fixture-policy.ts',
  ...[
    'artist-search-turn',
    'classifier',
    'engine',
    'handle-confirm-turn',
    'line-source',
    'respond',
    'route',
    'script',
  ].map(name => `apps/web/lib/chat/onboarding-script/${name}.ts`),
]);

/** Runtime dependencies map to rendered outcomes; unit tests certify their execution. */
export function onboardingCaptureRoutes(file) {
  if (file === MAC_SIGNIN_HANDBACK_FILE)
    return [MAC_SIGNIN_HANDBACK_CAPTURE_ROUTE];
  if (file === 'apps/web/app/(auth)/auth/native-return/page.tsx')
    return ['/auth/native-return'];
  if (CHECKOUT_FILES.has(file)) return [ONBOARDING_CHECKOUT_CAPTURE_ROUTE];
  if (WAITLIST_SEARCH_FILE.test(file)) return [WAITLIST_SEARCH_ROUTE];
  if (WAITLIST_RECEIPT_FILES.has(file)) return [WAITLIST_RECEIPT_ROUTE];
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
  if (
    !isOnboardingCaptureRoute(route) ||
    route === ONBOARDING_CHECKOUT_CAPTURE_ROUTE
  )
    return;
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
  // Step 2's covers, drawn here so a review never waits on Spotify's CDN.
  await page.route('https://i.scdn.co/image/render-cover-*', request => {
    const hue = 178 + 40 * Number(request.request().url().at(-1));
    return request.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="hsl(${hue} 35% 30%)"/></svg>`,
    });
  });
  await page.route('**/api/handle/check?*', request =>
    request.fulfill({ json: { available: true, reason: 'available' } })
  );
  await page.route('**/api/spotify/search?*', request => {
    if (new URL(request.request().url()).searchParams.get('q') === 'Alex New')
      return new Promise(() => {});
    return request.fulfill({
      json: [
        {
          id: 'alex-rivers',
          name: 'Alex Rivers',
          url: 'https://open.spotify.com/artist/alex-rivers',
          followers: 12300,
          popularity: 40,
        },
        {
          id: 'alex-rivera',
          name: 'Alex Rivera',
          url: 'https://open.spotify.com/artist/alex-rivera',
          followers: 4200,
          popularity: 30,
        },
      ],
    });
  });
}

export async function prepareOnboardingCapture(page, route, timeout = 30_000) {
  if (route === MAC_SIGNIN_HANDBACK_CAPTURE_ROUTE) {
    await page
      .getByRole('heading', { name: 'Return to Jovie' })
      .waitFor({ state: 'visible', timeout });
    await page
      .getByText('This sign-in link is missing required information.', {
        exact: false,
      })
      .waitFor({ state: 'visible', timeout });
    return { state: MAC_SIGNIN_HANDBACK_RECOVERY, presentationOnly: true };
  }
  if (!isOnboardingCaptureRoute(route)) return null;
  const state = `onboarding-${route.split('/').at(-1)}`;
  const visible = locator => locator.waitFor({ state: 'visible', timeout });
  if (route === ONBOARDING_CHECKOUT_CAPTURE_ROUTE) {
    const offer = page.getByTestId('onboarding-checkout-offer-lines');
    await visible(offer);
    await visible(page.getByTestId('onboarding-checkout-start'));
    return { state, presentationOnly: true };
  }
  await visible(page.getByTestId(state));
  if (route === WAITLIST_SEARCH_ROUTE) {
    const field = page.getByRole('combobox', {
      name: 'Search Spotify artists',
    });
    const results = page.getByRole('listbox', {
      name: 'Spotify Artist Results',
    });
    await field.fill('Alex');
    await visible(page.getByRole('button', { name: /Alex Rivers/ }));
    await field.press('ArrowDown');
    const activeId = await field.getAttribute('aria-activedescendant');
    const active = results.getByRole('option', { name: /Alex Rivers/ });
    if (!activeId || (await active.getAttribute('id')) !== activeId)
      throw new Error('Waitlist search did not expose the highlighted option');
    if ((await results.getAttribute('tabindex')) !== '-1')
      throw new Error('Hidden waitlist results are in the Tab order');
  } else if (state.includes('picker')) {
    // An unanswered artist picker opens step 1 (JOV-17962).
    const step = page.getByTestId('onboarding-who-step');
    const field = step.getByRole('combobox', { name: 'Who are you?' });
    const enabledMatch = step.getByRole('option', {
      name: /Alex Rivers/,
      disabled: false,
    });
    await visible(field);
    if (await field.inputValue())
      throw new Error('Category became an artist query');
    await field.fill('Alex');
    await visible(enabledMatch);
    await field.fill('Alex New');
    await visible(page.getByText('Searching Spotify.', { exact: true }));
    if (await enabledMatch.count())
      throw new Error('Previous-query artist remained selectable');
    await field.fill('Alex');
    await visible(enabledMatch);
  } else if (state.endsWith('music')) {
    const step = page.getByTestId('onboarding-music-step');
    await visible(step.getByRole('heading', { name: 'Is this you?' }));
    await visible(step.getByText('Alex Rivers', { exact: true }));
    await visible(step.getByRole('img', { name: 'Release 1' }));
    await visible(step.getByRole('button', { name: 'That’s Me' }));
  } else if (state.endsWith('address')) {
    const step = page.getByTestId('onboarding-address-step');
    await visible(step.getByRole('heading', { name: 'Pick your address' }));
    await visible(step.getByText('It’s yours if you want it'));
    await visible(
      step.getByRole('button', { name: 'Continue', disabled: false })
    );
  } else if (state.endsWith('live')) {
    await visible(page.getByRole('heading', { name: 'Your page is live' }));
    await visible(page.getByRole('button', { name: 'Share It' }));
    await visible(
      page
        .getByTestId('onboarding-live-page')
        .getByText('Ivo Lindqvist')
        .first()
    );
  } else if (state.endsWith('recovery')) {
    await visible(
      page.getByRole('heading', {
        name: 'Let’s pick up where you left off',
        exact: true,
      })
    );
    await visible(
      page.getByText('We couldn’t load your last step', { exact: true })
    );
    for (const name of ['Try Again', 'Start Over'])
      await visible(page.getByRole('button', { name, exact: true }));
    if (
      (await page.getByRole('link', { name: 'Open Jovie' }).count()) ||
      (await page.getByRole('button', { name: 'Log Out' }).count())
    ) {
      throw new Error('Recovery showed unverified account actions');
    }
  } else if (state.includes('waitlist')) {
    await visible(
      page.getByRole('heading', {
        name: 'Your address is saved',
        exact: true,
      })
    );
    await visible(page.getByText('jov.ie/alexrivers', { exact: true }));
    for (const name of ['Check Again', 'Sign Out'])
      await visible(page.getByRole('button', { name, exact: true }));
  }
  if (state.includes('picker')) {
    await visible(page.getByTestId('onboarding-who-scratch'));
  }
  return { state, presentationOnly: true };
}

export function hasOnboardingCaptureState(route, observed) {
  if (route === MAC_SIGNIN_HANDBACK_CAPTURE_ROUTE)
    return (
      observed?.state === MAC_SIGNIN_HANDBACK_RECOVERY &&
      observed.presentationOnly === true
    );
  return (
    !isOnboardingCaptureRoute(route) ||
    (observed?.state === `onboarding-${route.split('/').at(-1)}` &&
      observed.presentationOnly === true)
  );
}
