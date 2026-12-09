import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [390, 1200]) {
  test(`Mac sign-in fallback fits the screen at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(APP_ROUTES.AUTH_NATIVE_COMPLETE, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('main')).toHaveCount(1);
    await expect(
      page
        .getByRole('main')
        .getByRole('heading', { name: 'Sign-in did not complete' })
    ).toBeInViewport();
    await expect(
      page.getByText(/close this window and start sign-in/i)
    ).toBeInViewport();
    await testInfo.attach('native-sign-in-fallback', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  });

  test(`Mac sign-in opens a new onboarding document at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'electronAPI', {
        value: {
          consumeDesktopAuthCompletion: async () => ({
            ok: true,
            completion: {
              code: 'fixture-exchange-code',
              state: 'fixture-state',
              codeVerifier: 'fixture-verifier',
            },
          }),
          getDesktopPasskeyState: async () => ({ available: false }),
        },
      });
    });

    // Only the native bridge and token exchange are fixtures. The loading
    // screen, Next.js routing, and onboarding destination run in the browser.
    let releaseExchange!: () => void;
    const ready = new Promise<void>(resolve => {
      releaseExchange = resolve;
    });
    await page.route('**/api/auth/native/exchange', async route => {
      await ready;
      await route.fulfill({
        json: {
          ticket: 'fixture-ticket',
          returnTo: '/start?fresh_signup=true',
        },
      });
    });
    await page.route('**/api/auth/one-time-token/verify', route =>
      route.fulfill({ json: { success: true } })
    );

    try {
      await page.goto(APP_ROUTES.AUTH_NATIVE_COMPLETE, {
        waitUntil: 'domcontentloaded',
      });
      const loading = page.getByRole('heading', { name: 'Completing sign-in' });
      await expect(loading).toBeInViewport();
      await expect(
        page.getByText('Jovie will open your workspace in a moment.')
      ).toBeInViewport();
      await testInfo.attach('native-sign-in-completing', {
        body: await page.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });

      const newDocument = page.waitForRequest(request => {
        const url = new URL(request.url());
        return (
          request.isNavigationRequest() &&
          request.resourceType() === 'document' &&
          url.pathname === '/start' &&
          url.searchParams.get('fresh_signup') === 'true'
        );
      });
      releaseExchange();
      await newDocument;
      await expect(page).toHaveURL(/\/start\?fresh_signup=true$/);
      await expect(
        page.getByRole('textbox', { name: /chat message input/i })
      ).toBeEditable();
      await expect(loading).toHaveCount(0);
    } finally {
      releaseExchange();
    }
  });
}

const handoffRoutes = [
  {
    route: APP_ROUTES.AUTH_RETURN,
    heading: 'Return to Jovie',
    action: 'Return to Jovie',
  },
  {
    route: APP_ROUTES.AUTH_NATIVE_RETURN,
    heading: 'Return to Jovie',
    action: null,
  },
  {
    route: APP_ROUTES.AUTH_IOS_COMPLETE,
    heading: 'Return to Jovie',
    action: null,
  },
  {
    route: APP_ROUTES.MOBILE_AUTH_RETURN,
    heading: 'Start Again In The App',
    action: 'Open downloads',
  },
] as const;

for (const { route, heading, action } of handoffRoutes) {
  test(`${route} has one landmark and fits a compact screen`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto(route, { waitUntil: 'domcontentloaded' });

    const main = page.getByRole('main');
    await expect(page.locator('main')).toHaveCount(1);
    await expect(main.getByRole('heading', { name: heading })).toBeInViewport();

    if (action) {
      await expect(main.getByRole('link', { name: action })).toBeInViewport();
    } else {
      await expect(
        main.getByText(/missing required information/i)
      ).toBeInViewport();
      await expect(main.getByRole('link')).toHaveCount(0);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
    const accessibility = await new AxeBuilder({ page })
      .include('main')
      .withRules(['color-contrast'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    await testInfo.attach('native-handoff-compact', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  });
}
