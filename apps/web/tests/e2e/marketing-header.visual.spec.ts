import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { expect, test } from './setup';

test.use({ storageState: { cookies: [], origins: [] } });

test('marketing routes share the approved header and full footer @smoke', async ({
  page,
}) => {
  const claim = getClaimProfileIntent();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      '/',
      '/pricing',
      '/solutions/artists',
      '/artist-profiles',
      '/product',
      '/support',
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      const header = page.getByTestId('header-nav');
      await expect(header).toHaveCount(1);
      await expect(header).toHaveAttribute(
        'data-presentation',
        'marketing-glass'
      );
      const logo = header.getByTestId('site-logo-link');
      await expect(logo.locator('svg')).toHaveCount(1);
      // Temporary (JOV-17949): the homepage keeps its mark until its saved
      // pictures can be redrawn.
      const showsMark = path === '/';
      await expect(logo.locator('[data-wordmark-master]')).toHaveCount(
        showsMark ? 0 : 1
      );
      await expect(logo.locator('[data-brand-mark-size]')).toHaveCount(
        showsMark ? 1 : 0
      );

      const primaryNavigation = page.getByRole('navigation', {
        name: 'Primary Navigation',
        exact: true,
      });
      await expect(primaryNavigation).toHaveCount(1);

      const navigation =
        width === 390
          ? page.getByRole('navigation', { name: 'Mobile Navigation' })
          : primaryNavigation;
      if (width === 390) {
        await header.getByRole('button', { name: 'Open menu' }).press('Enter');
        await expect(navigation.getByRole('link').first()).toBeFocused();
        await expect(navigation).toHaveCount(1);
        await expect(primaryNavigation).toHaveCount(0);
        const sheet = await navigation.boundingBox();
        expect(sheet).not.toBeNull();
        expect(sheet?.width).toBe(width);
        expect(sheet?.y).toBeGreaterThanOrEqual(0);
      }
      const customers = navigation.getByRole('link', { name: 'Customers' });
      await expect(customers).toHaveAttribute('href', '/solutions/artists');
      if (width !== 390) {
        await logo.focus();
        await page.keyboard.press('Tab');
        await expect(customers).toBeFocused();
      }
      const pricing = navigation.getByRole('link', {
        name: 'Pricing',
        exact: true,
      });
      await expect(pricing).toBeVisible();
      if (path === '/pricing')
        await expect(pricing).toHaveAttribute('aria-current', 'page');
      if (path === '/solutions/artists')
        await expect(customers).toHaveAttribute('aria-current', 'page');
      await expect(
        navigation.getByRole('link', { name: claim.label })
      ).toHaveAttribute('href', claim.href);
      if (width === 390) {
        await page.keyboard.press('Escape');
        await expect(
          header.getByRole('button', { name: 'Open menu' })
        ).toBeFocused();
        await expect(navigation).toHaveCount(0);
        await expect(primaryNavigation).toHaveCount(1);
      }
      await expect(
        page
          .getByTestId('marketing-footer')
          .getByRole('navigation', { name: 'Footer', exact: true })
      ).toBeVisible();
    }
  }

  await page
    .getByTestId('header-nav')
    .getByRole('button', { name: 'Open menu' })
    .press('Enter');
  const mobileNavigation = page.getByRole('navigation', {
    name: 'Mobile Navigation',
  });
  await expect(mobileNavigation).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(mobileNavigation).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Primary Navigation' })
  ).toHaveCount(1);
});
