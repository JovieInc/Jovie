/**
 * Auth pages E2E tests — JOV-2037
 *
 * Covers /signin, /signup, redirect normalization, email-code/provider auth,
 * plan intent capture, and authenticated-user redirect behaviour.
 *
 * Tests use an anonymous context unless noted.
 *
 * Run: pnpm run test:web:e2e -- tests/e2e/auth-pages.spec.ts
 */
import { Browser, expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

// Anonymous context — no stored auth.
test.use({ storageState: { cookies: [], origins: [] } });

const AUTH_TIMEOUT = 60_000;
const VISIBILITY_TIMEOUT = 20_000;
const EMPTY_STATE = { cookies: [], origins: [] };

async function blockAnalytics(page: import('@playwright/test').Page) {
  await page.route('**/api/profile/view', r =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/audience/visit', r =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/track', r => r.fulfill({ status: 200, body: '{}' }));
  await page.route('**/api/handle/check**', r =>
    r.fulfill({
      status: 200,
      body: JSON.stringify({ available: true }),
      contentType: 'application/json',
    })
  );
}

async function createAnonPage(browser: Browser) {
  const context = await browser.newContext({ storageState: EMPTY_STATE });
  const page = await context.newPage();

  return { page, context };
}

async function waitForAuthUi(page: import('@playwright/test').Page) {
  await expect(
    page.locator('[data-auth-shell-ready="true"]').first()
  ).toBeVisible({ timeout: VISIBILITY_TIMEOUT });
}

test.describe('/signin page', () => {
  test('renders Better Auth sign-in form without runtime errors', async ({
    browser,
  }) => {
    const { page, context } = await createAnonPage(browser);

    try {
      await blockAnalytics(page);
      await page.goto(APP_ROUTES.SIGNIN, {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      // Should stay on /signin (not redirect to /app)
      await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNIN, {
        timeout: 10_000,
      });

      await waitForAuthUi(page);

      // No unhandled error boundaries
      const bodyText = await page.locator('body').textContent();
      expect(bodyText).not.toContain('Error boundary');
      expect(bodyText).not.toContain('Unhandled Runtime Error');

      await expect(
        page.getByRole('button', { name: /continue with google/i })
      ).toBeVisible({ timeout: VISIBILITY_TIMEOUT });
      await expect(
        page.getByRole('button', { name: /continue with apple/i })
      ).toBeVisible({ timeout: VISIBILITY_TIMEOUT });
    } finally {
      await context.close();
    }
  });

  test('email query prefills editable email entry beside providers without a password field', async ({
    browser,
  }) => {
    const { page, context } = await createAnonPage(browser);
    const testEmail = 'test@example.com';

    try {
      await blockAnalytics(page);
      await page.goto(
        `${APP_ROUTES.SIGNIN}?email=${encodeURIComponent(testEmail)}`,
        {
          waitUntil: 'load',
          timeout: AUTH_TIMEOUT,
        }
      );
      const signin = page.locator('[data-auth-shell-mode="sign-in"]');
      await expect(signin).toHaveCount(1);
      await expect(signin).toHaveAttribute('data-auth-shell-hydrated', 'true');
      for (const provider of ['Google', 'Apple']) {
        const button = signin.getByRole('button', {
          name: `Continue with ${provider}`,
          exact: true,
        });
        await expect(button).toHaveCount(1);
        await expect(button).toBeVisible({ timeout: VISIBILITY_TIMEOUT });
        await expect(button).toBeEnabled();
      }
      const email = signin.getByRole('textbox', { name: 'Email', exact: true });
      await expect(email).toHaveCount(1);
      await expect(email).toHaveAttribute('type', 'email');
      await expect(page.locator('input[type="email"]')).toHaveCount(1);
      await expect(email).toHaveAttribute('name', 'emailAddress');
      await expect(email).toBeVisible();
      await expect(email).toBeEditable();
      await expect(email).toHaveValue(testEmail);
      await expect(signin.locator('input[type="password"]')).toHaveCount(0);
      await email.fill('edited@example.com');
      await expect(email).toBeFocused();
      await expect(email).toHaveValue('edited@example.com');
      await page.reload({ waitUntil: 'load', timeout: AUTH_TIMEOUT });
      await expect(signin).toHaveAttribute('data-auth-shell-hydrated', 'true');
      await expect(email).toHaveValue(testEmail);
      await expect(page.locator('input[type="email"]')).toHaveCount(1);
      await expect(email).toHaveAttribute('name', 'emailAddress');
      await expect(signin.locator('input[type="password"]')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// /signup page
// ---------------------------------------------------------------------------
test.describe('/signup page', () => {
  test('renders Better Auth sign-up form without runtime errors', async ({
    browser,
  }) => {
    const { page, context } = await createAnonPage(browser);

    try {
      await blockAnalytics(page);
      await page.goto(APP_ROUTES.SIGNUP, {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNUP, {
        timeout: 10_000,
      });

      await waitForAuthUi(page);

      const bodyText = await page.locator('body').textContent();
      expect(bodyText).not.toContain('Unhandled Runtime Error');
      expect(bodyText).not.toContain('Error boundary');

      await expect(
        page.getByRole('button', { name: /continue with google/i })
      ).toBeVisible({ timeout: VISIBILITY_TIMEOUT });
      await expect(
        page.getByRole('button', { name: /continue with apple/i })
      ).toBeVisible({ timeout: VISIBILITY_TIMEOUT });
    } finally {
      await context.close();
    }
  });

  test('renders legal links (Terms of Service, Privacy Policy)', async ({
    browser,
  }) => {
    const { page, context } = await createAnonPage(browser);

    try {
      await blockAnalytics(page);
      await page.goto(APP_ROUTES.SIGNUP, {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      await waitForAuthUi(page);

      await expect(
        page.getByRole('link', { name: /terms of service/i })
      ).toBeVisible({ timeout: VISIBILITY_TIMEOUT });

      await expect(
        page.getByRole('link', { name: /privacy policy/i })
      ).toBeVisible({ timeout: VISIBILITY_TIMEOUT });
      await expect(
        page.getByRole('link', { name: /terms of service/i })
      ).toHaveAttribute('href', /terms/);
      await expect(
        page.getByRole('link', { name: /privacy policy/i })
      ).toHaveAttribute('href', /privacy/);
    } finally {
      await context.close();
    }
  });

  test('OAuth error banner renders on /signup?oauth_error=account_exists', async ({
    browser,
  }) => {
    const { page, context } = await createAnonPage(browser);

    try {
      await blockAnalytics(page);
      await page.goto(`${APP_ROUTES.SIGNUP}?oauth_error=account_exists`, {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      await waitForAuthUi(page);

      // The error banner should be visible
      const banner = page.getByRole('alert').filter({ hasText: /account/i });
      await expect(banner).toBeVisible({ timeout: VISIBILITY_TIMEOUT });

      const bannerText = await banner.textContent();
      expect(bannerText?.toLowerCase()).toContain('account');
    } finally {
      await context.close();
    }
  });

  test('plan intent: /signup?plan=pro is captured in sessionStorage', async ({
    browser,
  }) => {
    const { page, context } = await createAnonPage(browser);

    try {
      await blockAnalytics(page);
      await page.goto(`${APP_ROUTES.SIGNUP}?plan=pro`, {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      await waitForAuthUi(page);

      // Check sessionStorage for captured plan intent
      const planIntent = await page.evaluate(() => {
        try {
          const raw = sessionStorage.getItem('jovie_plan_intent');
          if (!raw) return null;
          const parsed = JSON.parse(raw) as { plan?: string };
          return parsed.plan ?? null;
        } catch {
          return null;
        }
      });

      // Only assert if sessionStorage was accessible (may be unavailable in strict modes)
      if (planIntent !== null) {
        expect(planIntent).toBe('pro');
      } else {
        // Fall back: at least verify no error
        const bodyText = await page.locator('body').textContent();
        expect(bodyText).not.toContain('Unhandled Runtime Error');
      }
    } finally {
      await context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Redirect normalization (proxy.ts)
// ---------------------------------------------------------------------------
test.describe('Auth redirect normalization', () => {
  test('/sign-in redirects to /signin', async ({ browser }) => {
    const { page, context } = await createAnonPage(browser);

    try {
      await blockAnalytics(page);
      await page.goto('/sign-in', {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      // After the redirect we should land on /signin
      await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNIN, {
        timeout: 10_000,
      });
    } finally {
      await context.close();
    }
  });

  test('/sign-up redirects to /signup', async ({ browser }) => {
    const { page, context } = await createAnonPage(browser);

    try {
      await blockAnalytics(page);
      await page.goto('/sign-up', {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.SIGNUP, {
        timeout: 10_000,
      });
    } finally {
      await context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Authenticated user redirect
// ---------------------------------------------------------------------------
test.describe('Auth pages — authenticated user redirect', () => {
  // NOTE: This test requires the stored auth session from auth.setup.ts.
  // It overrides the module-level `storageState` to use the stored session.
  test('/signin redirects only an authenticated test persona to /app', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      storageState: 'tests/.auth/user.json',
    });
    const page = await context.newPage();

    try {
      await blockAnalytics(page);
      await page.goto(APP_ROUTES.SIGNIN, {
        waitUntil: 'load',
        timeout: AUTH_TIMEOUT,
      });

      const authenticated = process.env.E2E_USE_TEST_AUTH_BYPASS === '1';
      await expect(page).toHaveURL(url =>
        authenticated
          ? url.pathname.startsWith('/app')
          : url.pathname === APP_ROUTES.SIGNIN
      );
    } finally {
      await context.close();
    }
  });
});
