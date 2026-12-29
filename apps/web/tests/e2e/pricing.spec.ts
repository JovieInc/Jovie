import AxeBuilder from '@axe-core/playwright';
import { permittedLogoAssetIds } from '@/data/product-truth/logo-permissions';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';
import { PRO_AMOUNT, PRO_NAME } from './helpers/pro-offer';
import { expect, test } from './setup';
import { SMOKE_TIMEOUTS, waitForHydration } from './utils/smoke-test-utils';

const isFastIteration = process.env.E2E_FAST_ITERATION === '1';

// Unauthenticated pricing page CTAs (no saved auth storageState).
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(
  isFastIteration,
  'Pricing coverage runs in the lighter content-gate fast lane'
);

test.describe('Pricing Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/profile/view', route =>
      route.fulfill({ status: 200, body: '{}' })
    );
    await page.route('**/api/audience/visit', route =>
      route.fulfill({ status: 200, body: '{}' })
    );
    await page.route('**/api/track', route =>
      route.fulfill({ status: 200, body: '{}' })
    );
    await page.goto('/pricing', {
      waitUntil: 'domcontentloaded',
      timeout: SMOKE_TIMEOUTS.NAVIGATION,
    });
    await waitForHydration(page);
  });

  test('certifies the canonical pricing footer across responsive states', async ({
    page,
  }, testInfo) => {
    const footer = page.getByTestId('marketing-footer');
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.evaluate(() => document.fonts.ready);
      await expect(footer).toHaveCount(1);
      await expect(footer).toHaveAttribute('data-footer-variant', 'expanded');
      await expect(
        footer.locator('p.mf-eyebrow', { hasText: 'Product' })
      ).toBeVisible();
      await expect(
        footer.getByRole('heading', { name: 'Product' })
      ).toHaveCount(0);
      await expect(
        footer.getByRole('link', { name: 'Privacy' })
      ).toHaveAttribute('href', '/legal/privacy');
      await expect(page.getByTestId('marketing-footer-cta')).toHaveCount(0);
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText('Two weeks of Pro, free.');
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth
        )
      ).toBe(true);

      const before = await footer.boundingBox();
      await page.evaluate(
        () =>
          new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          )
      );
      expect(await footer.boundingBox()).toEqual(before);
      const privacy = footer.getByRole('link', { name: 'Privacy' });
      await privacy.focus();
      await expect(privacy).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(footer.getByRole('link', { name: 'Terms' })).toBeFocused();

      const accessibility = await new AxeBuilder({ page })
        .include('[data-testid="marketing-footer"]')
        .options(wcag22AaAxeOptions())
        .analyze();
      expect(accessibility.violations).toEqual([]);
      await testInfo.attach(`pricing-${width}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
    }
  });

  test('presents one paid plan and both real release screens in order', async ({
    page,
  }) => {
    const main = page.getByRole('main');
    await expect(page).toHaveTitle(/Pricing/);
    await expect(main.locator('h1,h2')).toHaveText([
      'Two weeks of Pro, free.',
      'People join before it’s out.',
      'Know which app to post.',
      'Start with your next release.',
    ]);
    await expect(
      main.locator('[data-testid^="marketing-pricing-plan-"]')
    ).toHaveCount(1);
    const offer = page.getByTestId('marketing-pricing-plan-pro');
    await expect(offer).toContainText(PRO_NAME);
    await expect(offer).toContainText(PRO_AMOUNT);
    await expect(offer.getByRole('listitem')).toHaveText([
      /^The first week of every release/,
      /^A verified badge/,
    ]);
    await expect(
      main.getByRole('img', { name: /Paper Satellites by Ivo Lindqvist/ })
    ).toBeVisible();
    await expect(main.getByText('Launch through day 7')).toBeVisible();
    await expect(main.locator('dd')).toHaveText([
      '412 taps',
      '187 taps',
      '96 taps',
      '31 taps',
      '8 taps',
    ]);
    await expect(
      main.getByText(
        /Enterprise|Compare all features|Frequently asked questions/
      )
    ).toHaveCount(0);
  });

  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test(`keeps the offer accessible with motion set to ${reducedMotion}`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const audit = await new AxeBuilder({ page })
          .include('[data-testid="marketing-pricing-plan-pro"]')
          .options(wcag22AaAxeOptions())
          .analyze();
        expect(audit.violations).toEqual([]);
      }
    });
  }

  test('keeps campaign attribution when legacy launch pricing links redirect', async ({
    page,
  }) => {
    await page.goto(
      '/launch/pricing?utm_source=release-email&utm_campaign=fall',
      {
        waitUntil: 'domcontentloaded',
        timeout: SMOKE_TIMEOUTS.NAVIGATION,
      }
    );

    await expect(page).toHaveURL(
      /\/pricing\?utm_source=release-email&utm_campaign=fall$/
    );
    await expect(page.locator('h1')).toHaveText('Two weeks of Pro, free.');
  });

  test('has working call-to-action buttons', async ({ page }) => {
    const free = page.getByRole('link', { name: 'Start Free', exact: true });
    await expect(free).toHaveCount(2);
    for (const link of await free.all()) {
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', '/start');
    }
    await expect(
      page
        .getByTestId('marketing-pricing-plan-pro')
        .getByRole('link', { name: 'Get Pro today' })
    ).toHaveAttribute('href', '/start?plan=pro&interval=month');
  });

  test('shows pricing tier details', async ({ page }) => {
    // Verify page has substantial content (pricing details)
    const bodyText = await page.locator('body').textContent();
    expect(bodyText && bodyText.length > 500).toBe(true);
  });

  test('keeps the pricing explanation free of unsupported distribution-logo proof', async ({
    page,
  }) => {
    await expect(page.locator('.marketing-hero-logos')).toHaveCount(0);
    await expect(
      page.locator('main [data-testid="homepage-trust"]')
    ).toHaveCount(0);
  });

  test('keeps shared logo-bar assets inside the notification trust card (JOV-6849, JOV-7233)', async ({
    page,
  }) => {
    await page.goto('/artist-notifications', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    const logoBar = page.locator('main [data-testid="homepage-trust"]');
    if (permittedLogoAssetIds({ page: '/artist-notifications' }).length === 0) {
      await expect(logoBar).toHaveCount(0);
      await expect(page.locator('[data-logo-asset]')).toHaveCount(0);
      return;
    }
    await expect(logoBar).toBeVisible();
    const brokenImages = await logoBar
      .locator('img')
      .evaluateAll(imgs =>
        imgs
          .filter(img => !(img.complete && img.naturalWidth > 0))
          .map(img => img.getAttribute('src') ?? img.alt)
      );
    expect(brokenImages).toEqual([]);
    const logoCard = logoBar.locator(':scope > div');
    const logoFrames = logoCard.locator('[data-logo-asset]');

    for (const width of [375, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(logoCard).toBeVisible();

      const cardBox = await logoCard.boundingBox();
      const logoBoxes = await logoFrames.evaluateAll(frames =>
        frames.map(frame => {
          const rect = frame.getBoundingClientRect();
          return {
            id: frame.getAttribute('data-logo-asset'),
            left: rect.left,
            right: rect.right,
            width: rect.width,
          };
        })
      );

      expect(cardBox).not.toBeNull();
      for (const logoBox of logoBoxes) {
        expect
          .soft(logoBox.width, `${logoBox.id} width at ${width}px`)
          .toBeGreaterThan(0);
        expect
          .soft(logoBox.left, `${logoBox.id} left at ${width}px`)
          .toBeGreaterThanOrEqual(cardBox!.x);
        expect
          .soft(logoBox.right, `${logoBox.id} right at ${width}px`)
          .toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
      }
    }
  });
});
