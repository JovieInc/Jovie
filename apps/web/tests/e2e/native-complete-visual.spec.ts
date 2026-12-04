import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [390, 1200]) {
  test(`Mac sign-in fallback fits the screen at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/auth/native-complete', {
      waitUntil: 'domcontentloaded',
    });
    await expect(
      page.getByRole('heading', { name: 'Sign-in did not complete' })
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
      await page.goto('/auth/native-complete', {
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
