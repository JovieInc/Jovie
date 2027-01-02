import { expect, test } from './setup';
import { SMOKE_TIMEOUTS, waitForHydration } from './utils/smoke-test-utils';

test.use({ storageState: { cookies: [], origins: [] } });

async function interceptAnalytics(page: import('@playwright/test').Page) {
  await page.route('**/api/profile/view', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/audience/visit', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/track', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
}

async function expectNoHorizontalOverflow(
  page: import('@playwright/test').Page
) {
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test.describe('Artist Notifications Landing', () => {
  test.beforeEach(async ({ page }) => {
    await interceptAnalytics(page);
    await page.goto('/artist-notifications', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
  });

  test('hero renders with the new promise and claim CTA', async ({ page }) => {
    // One door (EVENT 2026-10-20): every marketing CTA claims a page and the
    // trial is in-app only, so the hero sells the claim entry, not a trial.
    const hero = page.getByTestId('artist-notifications-section-hero');
    await expect(
      hero.getByRole('heading', {
        name: /keep the people who find you\./i,
      })
    ).toBeVisible();
    await expect(
      hero.getByRole('link', { name: 'Claim Your Profile' })
    ).toHaveAttribute('href', '/start');
  });

  test('shows confirmation, countdown and Audience without a send or subscription action', async ({
    page,
  }) => {
    await expect(page.getByTestId('homepage-trust')).toHaveCount(0);
    await expect(
      page.getByText('Trusted by artists and teams releasing on')
    ).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: /your audience, counted\./i })
    ).toBeVisible();
    const email = page.frameLocator('iframe[title^="Turn on Jovie Alerts"]');
    await expect(
      email.getByText('Open Artist Page', { exact: true })
    ).toBeVisible();
    await expect(email.getByRole('link')).toHaveCount(0);
    await expect(
      page
        .getByTestId('artist-notifications-section-confirm')
        .getByRole('status')
    ).toHaveText('Check your email');
    const countdown = page.getByTestId(
      'artist-notifications-section-countdown'
    );
    await expect(
      countdown.getByTestId('release-countdown').locator('time')
    ).toBeVisible();
    await expect(countdown.getByRole('button')).toHaveCount(0);
    const close = page.getByTestId('artist-notifications-section-close');
    await expect(
      close.getByRole('heading', { name: 'Start your list.' })
    ).toBeVisible();
    await expect(
      close.getByRole('link', { name: /claim your profile/i })
    ).toHaveAttribute('href', '/start');
    await expect(
      close.getByText('Profile email sign-up is free on every plan.')
    ).toBeVisible();
    await expect(page.getByText('Owned audience')).toHaveCount(0);
    await expect(page.getByText('Automatic reactivation')).toHaveCount(0);
    await expect(page.getByText('Fan outcomes')).toHaveCount(0);
    await expect(page.getByText('Power features')).toHaveCount(0);
  });

  test('loads the proof pictures before scrolling and the close when approached', async ({
    page,
  }) => {
    const landing = page.locator('.artist-notifications-landing');
    const closeArt = page
      .getByTestId('artist-notifications-section-close')
      .locator('img');
    await expect(closeArt).toHaveAttribute('loading', 'lazy');
    await expect(closeArt).toHaveAttribute('width', '2880');
    await expect(closeArt).toHaveAttribute('height', '1440');
    await expect
      .poll(() =>
        landing
          .locator('img:not([loading="lazy"])')
          .evaluateAll(
            images =>
              images.length > 0 &&
              images.every(
                image =>
                  image instanceof HTMLImageElement &&
                  image.complete &&
                  image.naturalWidth > 0
              )
          )
      )
      .toBe(true);
    await closeArt.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        closeArt.evaluate(
          image =>
            image instanceof HTMLImageElement &&
            image.complete &&
            image.naturalWidth > 0
        )
      )
      .toBe(true);
  });

  test('stays intact on mobile without horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });

    await expect(
      page.getByRole('heading', {
        name: /keep the people who find you\./i,
      })
    ).toBeVisible({
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });

    await expectNoHorizontalOverflow(page);

    const claim = page
      .getByTestId('artist-notifications-section-close')
      .getByRole('link', { name: /claim your profile/i });
    await claim.scrollIntoViewIfNeeded();
    await expect(claim).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
