/**
 * Intercepted auth modal E2E tests.
 *
 * Covers soft navigations from the homepage and /pay into the root `@auth` parallel
 * route. Hard reloads are covered by auth-pages.spec.ts.
 *
 * Run: pnpm run test:web:e2e -- tests/e2e/auth-modal.spec.ts
 */
import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({ colorScheme: 'dark', storageState: { cookies: [], origins: [] } });

const AUTH_MODAL_TIMEOUT = 30_000;

function renderedDialogName(
  mode: 'signin' | 'signup',
  authUnavailable: boolean
) {
  if (authUnavailable) return 'Authentication unavailable';
  return mode === 'signin' ? 'Log in to Jovie' : 'Continue to Jovie';
}

async function blockAnalytics(page: import('@playwright/test').Page) {
  await page.route('**/api/profile/view', r =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/audience/visit', r =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/track', r => r.fulfill({ status: 200, body: '{}' }));
}

async function prepareHomepage(page: import('@playwright/test').Page) {
  await blockAnalytics(page);

  // Clerk → Better Auth migration: setupClerkTestingToken removed — the
  // dev bypass route mints a real BA session, no testing token needed.

  await page.goto('/', {
    waitUntil: 'domcontentloaded',
    timeout: AUTH_MODAL_TIMEOUT,
  });
  await waitForHydration(page, { timeout: AUTH_MODAL_TIMEOUT });

  const bodyText = await page
    .locator('body')
    .innerText()
    .catch(() => '');
  if (bodyText.includes('Manifest file is empty')) {
    await page.reload({
      waitUntil: 'domcontentloaded',
      timeout: AUTH_MODAL_TIMEOUT,
    });
    await waitForHydration(page, { timeout: AUTH_MODAL_TIMEOUT });
  }
}

async function claimPayHandle(
  page: import('@playwright/test').Page,
  submit: 'click' | 'enter' = 'click'
) {
  const handle = 'sampleclaim';
  await blockAnalytics(page);
  await page.route(`**/api/handle/check?handle=${handle}`, route =>
    route.fulfill({ json: { available: true } })
  );
  await page.goto(APP_ROUTES.PAY, {
    waitUntil: 'domcontentloaded',
    timeout: AUTH_MODAL_TIMEOUT,
  });
  await waitForHydration(page, { timeout: AUTH_MODAL_TIMEOUT });

  const section = page.getByTestId('marketing-section-cta');
  const input = section.getByRole('textbox', { name: 'Choose Your Handle' });
  await input.fill(handle);
  const claim = section.getByRole('button', { name: `Claim @${handle}` });
  await expect(claim).toBeVisible({ timeout: AUTH_MODAL_TIMEOUT });
  if (submit === 'enter') {
    await input.press('Enter');
  } else {
    await claim.click();
  }

  const target = `${APP_ROUTES.START}?handle=${handle}`;
  await expect(page).toHaveURL(
    `${APP_ROUTES.SIGNUP}?redirect_url=${encodeURIComponent(target)}`,
    { timeout: AUTH_MODAL_TIMEOUT }
  );
  await expect(page.locator('[data-auth-modal-shell]')).toBeVisible();
}

async function openInterceptedModal(
  page: import('@playwright/test').Page,
  mode: 'signin' | 'signup'
) {
  if (mode === 'signup') {
    await claimPayHandle(page);
  } else {
    await prepareHomepage(page);
    await page
      .getByRole('link', { name: /^log in$/i })
      .first()
      .click({ noWaitAfter: true, timeout: AUTH_MODAL_TIMEOUT });
  }

  await expect(page).toHaveURL(
    url =>
      url.pathname ===
      (mode === 'signin' ? APP_ROUTES.SIGNIN : APP_ROUTES.SIGNUP),
    { timeout: AUTH_MODAL_TIMEOUT }
  );

  await expect(page.getByRole('dialog')).toBeVisible({
    timeout: AUTH_MODAL_TIMEOUT,
  });
}

async function isAuthUnavailable(page: import('@playwright/test').Page) {
  const bodyText = await page
    .locator('body')
    .innerText()
    .catch(() => '');
  return /auth unavailable|authentication unavailable|clerk is not configured/i.test(
    bodyText
  );
}

async function expectSharedAuthSurface(page: import('@playwright/test').Page) {
  if (await isAuthUnavailable(page)) {
    return;
  }

  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('button', { name: /continue with google/i })
  ).toBeVisible({ timeout: AUTH_MODAL_TIMEOUT });
  await expect(
    dialog.getByRole('button', { name: /continue with apple/i })
  ).toBeVisible({ timeout: AUTH_MODAL_TIMEOUT });
  await expect(
    dialog.getByRole('link', { name: /terms of service/i })
  ).toHaveAttribute('href', /terms/);
  await expect(
    dialog.getByRole('link', { name: /privacy policy/i })
  ).toHaveAttribute('href', /privacy/);
}

test.describe('Intercepted auth modal', () => {
  for (const viewport of [
    { width: 375, height: 812 },
    { width: 390, height: 844 },
  ]) {
    test(`keeps the homepage header behind mobile sign-in at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await prepareHomepage(page);
      const header = page.getByTestId('header-nav');
      const initialLayer = await header.evaluate(
        el => getComputedStyle(el).zIndex
      );
      const menu = page.getByRole('button', { name: 'Open menu' });
      await menu.click();
      await page
        .getByRole('navigation', { name: 'Mobile Navigation' })
        .getByRole('link', { name: 'Log in', exact: true })
        .click();

      await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNIN);
      const dialog = page.locator('[data-auth-modal-shell]');
      await expect(dialog).toBeVisible();
      const headerLayer = await header.evaluate(el =>
        Number(getComputedStyle(el).zIndex)
      );
      for (const surface of [dialog, page.locator('[data-modal-backdrop]')]) {
        const layer = await surface.evaluate(el =>
          Number(getComputedStyle(el).zIndex)
        );
        expect(headerLayer).toBeLessThan(layer);
      }

      await expect(
        dialog.getByRole('button', { name: 'Back to homepage' })
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(url => url.pathname === '/');
      await expect(dialog).toBeHidden();
      await expect(header).toHaveCSS('z-index', initialLayer);
      await menu.click();
      await expect(
        page.getByRole('dialog', { name: 'Mobile Navigation' })
      ).toBeVisible();
    });
  }

  test('opens sign-in from the homepage header', async ({ page }) => {
    await openInterceptedModal(page, 'signin');

    await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNIN, {
      timeout: AUTH_MODAL_TIMEOUT,
    });
    await expect(page.getByRole('dialog')).toHaveAccessibleName(
      renderedDialogName('signin', await isAuthUnavailable(page))
    );
  });

  test('opens sign-up from the Pay handle claim button', async ({ page }) => {
    await openInterceptedModal(page, 'signup');

    await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNUP, {
      timeout: AUTH_MODAL_TIMEOUT,
    });
    await expect(page.getByRole('dialog')).toHaveAccessibleName(
      renderedDialogName('signup', await isAuthUnavailable(page))
    );
    await expectSharedAuthSurface(page);
  });

  test('submitting a Pay handle with Enter opens the same sign-up surface', async ({
    page,
  }) => {
    await claimPayHandle(page, 'enter');

    await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNUP, {
      timeout: AUTH_MODAL_TIMEOUT,
    });
    await expect(page.getByRole('dialog')).toHaveAccessibleName(
      renderedDialogName('signup', await isAuthUnavailable(page))
    );
    await expectSharedAuthSurface(page);
  });

  test('renders the intercepted sign-up surface full-screen on mobile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openInterceptedModal(page, 'signup');

    const dialogBox = await page.getByRole('dialog').boundingBox();
    expect(dialogBox?.x).toBeLessThanOrEqual(1);
    expect(dialogBox?.y).toBeLessThanOrEqual(1);
    expect(dialogBox?.width).toBeGreaterThanOrEqual(389);
    expect(dialogBox?.height).toBeGreaterThanOrEqual(843);
    await expectSharedAuthSurface(page);
  });

  test('provider slots are visible and stable while Better Auth resolves the session', async ({
    page,
  }) => {
    const sessionPath = /\/api\/auth\/get-session(?:\?|$)/;
    const session = Promise.withResolvers<void>();
    await page.route(sessionPath, async route => {
      await session.promise;
      await route.continue();
    });

    let request: import('@playwright/test').Request;
    try {
      [request] = await Promise.all([
        page.waitForRequest(sessionPath),
        openInterceptedModal(page, 'signup'),
      ]);
      const slots = page
        .getByRole('dialog')
        .locator('[data-auth-provider-slots]');
      await expect(slots).toBeVisible({ timeout: 1_000 });
      await expect(
        slots.locator('[data-auth-provider-slot="google"]')
      ).toContainText('Continue with Google');
      await expect(
        slots.locator('[data-auth-provider-slot="apple"]')
      ).toContainText('Continue with Apple');

      const before = await slots.evaluate(
        el => el.getBoundingClientRect().height
      );
      await page.waitForTimeout(800);
      const after = await slots.evaluate(
        el => el.getBoundingClientRect().height
      );
      expect(Math.abs(before - after)).toBeLessThan(1);
    } finally {
      session.resolve();
    }
    expect((await request.response())?.ok()).toBe(true);
  });

  test('Escape dismisses the intercepted modal', async ({ page }) => {
    await openInterceptedModal(page, 'signin');

    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).not.toBeVisible({
      timeout: 5_000,
    });
    await expect(page).toHaveURL(url => url.pathname === '/', {
      timeout: 5_000,
    });
  });

  test('back button dismisses the intercepted modal', async ({ page }) => {
    await openInterceptedModal(page, 'signin');

    await page.getByRole('button', { name: 'Back to homepage' }).click();

    await expect(page.getByRole('dialog')).not.toBeVisible({
      timeout: 5_000,
    });
    await expect(page).toHaveURL(url => url.pathname === '/', {
      timeout: 5_000,
    });
  });

  test('keyboard focus stays inside the intercepted modal', async ({
    page,
  }) => {
    await openInterceptedModal(page, 'signin');

    const dialog = page.getByRole('dialog');
    await page.keyboard.press('Tab');

    const focusedInsideDialog = await dialog.evaluate(dialogElement =>
      dialogElement.contains(document.activeElement)
    );
    expect(focusedInsideDialog).toBe(true);
  });
});
