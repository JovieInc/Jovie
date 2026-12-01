import { fileURLToPath } from 'node:url';

export const ONBOARDING_CAPTURE_ROUTES = [
  'picker',
  'recovery',
  'waitlist-reserved',
].map(state => `/renders/onboarding/${state}`);
export const ONBOARDING_INTAKE_CAPTURE_ROUTE =
  '/renders/onboarding/intake-retry';
export const ONBOARDING_INTAKE_PROOF_FILES = new Set([
  'apps/web/components/features/waitlist/WaitlistIntakeChat.tsx',
  'apps/web/components/features/waitlist/WaitlistIntakeChat.stories.tsx',
  'apps/web/tests/e2e/waitlist-intake-retry.spec.ts',
  '.github/scripts/pr-visual-intake-interaction.mjs',
  '.github/scripts/pr-visual-intake-reporter.mjs',
]);
export const ONBOARDING_RESTORED_CAPTURE_ROUTE = '/renders/onboarding/restored';
const RESTORED_ARTWORK_URL =
  'https://onboarding-fixture.public.blob.vercel-storage.com/take-me-over-remix.webp';

const WAITLIST_SEARCH_ROUTE = '/renders/onboarding/waitlist-artist-search';
const WAITLIST_SEARCH_FILE =
  /^apps\/web\/components\/features\/waitlist\/WaitlistSpotifySearch(?:\.stories)?\.tsx$/;

function isOnboardingCaptureRoute(route) {
  return (
    route === WAITLIST_SEARCH_ROUTE ||
    route === ONBOARDING_INTAKE_CAPTURE_ROUTE ||
    route === ONBOARDING_RESTORED_CAPTURE_ROUTE ||
    ONBOARDING_CAPTURE_ROUTES.includes(route)
  );
}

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
  'apps/web/components/features/onboarding/OnboardingShell.recovery.stories.tsx',
  'apps/web/components/features/onboarding/OnboardingSessionHeader.module.css',
  'apps/web/app/api/onboarding/conversation/route.ts',
  'apps/web/lib/queries/useArtistSearchQuery.ts',
  'apps/web/lib/queries/useUnifiedArtistSearchQuery.ts',
  'apps/web/lib/screen-cert/OnboardingRenderFixture.tsx',
  'apps/web/app/(dynamic)/renders/onboarding/[surface]/page.tsx',
  'apps/web/lib/render-fixture-policy.ts',
  ...['artist-search-turn', 'classifier', 'engine', 'route'].map(
    name => `apps/web/lib/chat/onboarding-script/${name}.ts`
  ),
]);

/** Runtime dependencies map to rendered outcomes; unit tests certify their execution. */
export function onboardingCaptureRoutes(file) {
  if (ONBOARDING_INTAKE_PROOF_FILES.has(file))
    return [ONBOARDING_INTAKE_CAPTURE_ROUTE];
  if (
    file === 'apps/web/lib/screen-cert/onboarding-confirmed-profile.ts' ||
    file ===
      'apps/web/components/features/onboarding/OnboardingProfileRail.module.css'
  )
    return [ONBOARDING_RESTORED_CAPTURE_ROUTE];
  if (
    /^apps\/web\/components\/features\/onboarding\/(?:OnboardingProfilePeekStrip|OnboardingProfilePreviewDrawer|onboarding-profile-preview)(?:\.stories)?\.tsx?$/.test(
      file
    )
  )
    return [ONBOARDING_RESTORED_CAPTURE_ROUTE];
  if (WAITLIST_SEARCH_FILE.test(file)) return [WAITLIST_SEARCH_ROUTE];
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
  if (!isOnboardingCaptureRoute(route)) return;
  if (route === ONBOARDING_INTAKE_CAPTURE_ROUTE)
    await page.route('**/api/onboarding/intake', request => request.abort());
  if (route === ONBOARDING_RESTORED_CAPTURE_ROUTE) {
    await page.route('**/api/handle/check?handle=timwhite', request =>
      request.fulfill({ json: { available: true, handle: 'timwhite' } })
    );
    await page.route(RESTORED_ARTWORK_URL, request =>
      request.fulfill({
        path: fileURLToPath(
          new URL(
            '../../apps/web/public/img/releases/take-me-over-remix.webp',
            import.meta.url
          )
        ),
        contentType: 'image/webp',
      })
    );
  }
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

async function requireUnclipped(locator, label, text = false) {
  const geometry = await locator.evaluate(function readUnclipped(node) {
    const rect = node.getBoundingClientRect();
    const view = node.ownerDocument.defaultView;
    let visible =
      rect.width > 0 &&
      rect.height > 0 &&
      rect.left >= -1 &&
      rect.top >= -1 &&
      rect.right <= view.innerWidth + 1 &&
      rect.bottom <= view.innerHeight + 1;
    for (
      let parent = node.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      const clip = parent.getBoundingClientRect();
      const style = view.getComputedStyle(parent);
      if (/auto|scroll|hidden|clip/.test(style.overflowX))
        visible &&= rect.left >= clip.left - 1 && rect.right <= clip.right + 1;
      if (/auto|scroll|hidden|clip/.test(style.overflowY))
        visible &&= rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1;
    }
    return { visible, textFits: node.scrollWidth <= node.clientWidth + 1 };
  });
  if (!geometry.visible || (text && !geometry.textFits))
    throw new Error(`${label} is clipped or outside its usable viewport`);
}

async function requireIntakeLayout(page, fixture, goal, save) {
  const conversation = fixture.getByRole('log', {
    name: 'Access Request Conversation',
  });
  const extent = await conversation.evaluate(function readScrollRegion(node) {
    return { height: node.clientHeight, contentHeight: node.scrollHeight };
  });
  if (extent.height <= 0 || extent.contentHeight <= extent.height)
    throw new Error('Intake conversation does not own a bounded scroll area');
  for (const key of ['Home', 'End']) {
    await conversation.press(key);
    await page.waitForFunction(
      ({ log, atEnd }) => {
        return (
          log &&
          (atEnd
            ? Math.abs(log.scrollHeight - log.clientHeight - log.scrollTop) <= 1
            : log.scrollTop === 0)
        );
      },
      { log: await conversation.elementHandle(), atEnd: key === 'End' }
    );
  }
  const viewportFits = await page
    .locator('html')
    .evaluate(function readViewportFit(root) {
      const view = root.ownerDocument.defaultView;
      return (
        view.scrollY === 0 &&
        root.scrollHeight <= view.innerHeight + 1 &&
        root.scrollWidth <= view.innerWidth + 1
      );
    });
  if (!viewportFits) throw new Error('Intake overflowed the document viewport');
  await requireUnclipped(
    fixture.getByRole('heading', { name: 'Request Access' }),
    'Intake heading'
  );
  await requireUnclipped(
    conversation.getByText(
      'What would make Jovie obviously useful for you this quarter?',
      { exact: true }
    ),
    'Final intake question'
  );
  await requireUnclipped(goal, 'Intake answer');
  await requireUnclipped(save, 'Save request');
  await goal.focus();
}

async function requireConfirmedProfile(page, visible) {
  const trigger = page.getByRole('button', { name: /^Open Profile Preview:/ });
  const expanded = await trigger.isVisible();
  let preview = page.getByTestId('onboarding-profile-rail');
  if (expanded) {
    await trigger.click();
    const drawer = page.locator(
      '[data-testid="onboarding-mobile-profile-preview"][data-rail-phase="open"]'
    );
    await visible(drawer);
    preview = drawer.getByTestId('onboarding-profile-rail-inline');
  }
  await visible(preview);
  await visible(preview.getByText('Tim White', { exact: true }).first());
  if (
    (await preview.getAttribute('data-preview-state')) !== 'ready' ||
    (await preview.getAttribute('data-catalog-releases')) !== '1'
  )
    throw new Error('Confirmed profile did not restore its catalog');
  await visible(preview.getByText('Take Me Over', { exact: true }));
  const artwork = preview.getByRole('img', { name: 'Take Me Over artwork' });
  await visible(artwork);
  const decoded = await artwork.evaluate(async image => {
    await image.decode();
    return image.complete && image.naturalWidth > 0;
  });
  if (!decoded) throw new Error('Confirmed catalog artwork did not decode');
  if (expanded) {
    const fillsWidth = await preview
      .getByTestId('onboarding-phone-preview')
      .evaluate(function readPreviewWidth(node) {
        const hero = node.closest(
          '[data-testid="onboarding-profile-bento"]'
        )?.firstElementChild;
        if (!hero) return false;
        const style = node.ownerDocument.defaultView.getComputedStyle(hero);
        const available =
          hero.clientWidth -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight);
        return node.getBoundingClientRect().width >= available - 2;
      });
    if (!fillsWidth)
      throw new Error('Expanded profile retained thumbnail width');
    const title = preview.getByText('Take Me Over', { exact: true });
    await title.scrollIntoViewIfNeeded();
    await requireUnclipped(title, 'Release title', true);
    const listen = preview.getByRole('link', {
      name: 'Listen now',
      exact: true,
    });
    await visible(listen);
    await listen.scrollIntoViewIfNeeded();
    await requireUnclipped(listen, 'Release listening action');
  }
  return expanded;
}

export async function prepareOnboardingCapture(page, route, timeout = 30_000) {
  if (!isOnboardingCaptureRoute(route)) return null;
  const state = `onboarding-${route.split('/').at(-1)}`;
  await page.getByTestId(state).waitFor({ state: 'visible', timeout });
  const visible = locator => locator.waitFor({ state: 'visible', timeout });
  const expectedStep = state.endsWith('picker')
    ? 'find'
    : state.endsWith('restored')
      ? 'claim'
      : null;
  if (expectedStep)
    await page
      .locator(
        `[data-testid="onboarding-start-step-rail"][data-active-step="${expectedStep}"]`
      )
      .waitFor({ state: 'visible', timeout });
  if (route === ONBOARDING_INTAKE_CAPTURE_ROUTE) {
    const fixture = page.getByTestId(state);
    const answer = async value => {
      await fixture.getByRole('textbox').fill(value);
      await fixture.getByRole('button', { name: 'Send answer' }).click();
    };
    await answer('artist');
    await answer('https://instagram.com/artist');
    await fixture.getByRole('button', { name: 'Skip' }).click();
    await fixture.getByRole('button', { name: 'Skip' }).click();
    await answer('A new single rollout');
    await answer('Keeping assets organized');
    const goal = fixture.getByRole('textbox', {
      name: 'What would make Jovie obviously useful for you this quarter?',
    });
    await goal.fill('Reach more listeners');
    const save = fixture.getByRole('button', { name: 'Save request' });
    await visible(save);
    if (
      !(await save.isEnabled()) ||
      (await goal.inputValue()) !== 'Reach more listeners'
    )
      throw new Error('Intake was not ready for its first save');
    await requireIntakeLayout(page, fixture, goal, save);
    return {
      state,
      intakeEvidence: 'before-first-save',
      intakeLayoutVerified: true,
      presentationOnly: true,
    };
  }
  if (route === ONBOARDING_RESTORED_CAPTURE_ROUTE) {
    const composer = page.getByRole('textbox', { name: 'Chat Message Input' });
    await visible(composer);
    const draft = 'I want to plan my next release.';
    await composer.fill(draft);
    const expanded = await requireConfirmedProfile(page, visible);
    const closeAndCheckDraft = async () => {
      await page.keyboard.press('Escape');
      await page
        .locator(
          '[data-testid="onboarding-mobile-profile-preview"][data-rail-phase="closed"]'
        )
        .waitFor({ state: 'attached', timeout });
      if ((await composer.inputValue()) !== draft)
        throw new Error('Profile preview changed the composer draft');
      const focused = await page
        .getByRole('button', { name: /^Open Profile Preview:/ })
        .evaluate(function readPreviewFocus(node) {
          return node === node.ownerDocument.activeElement;
        });
      if (!focused)
        throw new Error('Profile preview did not return focus to its trigger');
    };
    let largeTextVerified = false;
    if (expanded) {
      await closeAndCheckDraft();
      await requireConfirmedProfile(page, visible);
    } else {
      const root = page.locator('html');
      const fontSize = await root.evaluate(node => node.style.fontSize);
      await root.evaluate((node, value) => {
        node.style.fontSize = value;
      }, '32px');
      await visible(
        page.getByRole('button', { name: /^Open Profile Preview:/ })
      );
      if (!(await requireConfirmedProfile(page, visible)))
        throw new Error('Large text did not expose a full profile preview');
      await closeAndCheckDraft();
      await root.evaluate((node, value) => {
        node.style.fontSize = value;
      }, fontSize);
      await visible(page.getByTestId('onboarding-profile-rail'));
      largeTextVerified = true;
    }
    return {
      state,
      profileEvidence: expanded
        ? 'expanded-catalog-artwork-decoded'
        : 'catalog-artwork-decoded',
      largeTextVerified,
      previewLayoutVerified: true,
      presentationOnly: true,
    };
  }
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
    if (
      (await page.getByTestId('onboarding-profile-peek-strip').count()) ||
      (await page.getByTestId('onboarding-profile-rail').count())
    )
      throw new Error('Unconfirmed picker showed a claimed profile');
    if (page.viewportSize().width >= 1024) {
      const preview = page.locator('.system-b-onboarding-preview-column');
      await visible(preview);
      const bounds = await preview.boundingBox();
      if (!bounds || bounds.width <= 0)
        throw new Error(
          'Unconfirmed picker did not reserve its preview column'
        );
    }
    await visible(page.getByRole('textbox', { name: 'Chat Message Input' }));
  }
  return { state, presentationOnly: true };
}

export function hasOnboardingCaptureState(route, observed) {
  return (
    !isOnboardingCaptureRoute(route) ||
    (observed?.state === `onboarding-${route.split('/').at(-1)}` &&
      observed.presentationOnly === true &&
      (route !== ONBOARDING_INTAKE_CAPTURE_ROUTE ||
        (observed.intakeEvidence === 'before-first-save' &&
          observed.intakeLayoutVerified === true)) &&
      (route !== ONBOARDING_RESTORED_CAPTURE_ROUTE ||
        (observed.previewLayoutVerified === true &&
          (observed.profileEvidence === 'expanded-catalog-artwork-decoded' ||
            (observed.profileEvidence === 'catalog-artwork-decoded' &&
              observed.largeTextVerified === true)))))
  );
}
