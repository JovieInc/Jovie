import AxeBuilder from '@axe-core/playwright';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';
import { expect, test } from './setup';
import { installPublicRouteMocks } from './utils/public-surface-helpers';

test.describe('Jovie Card marketing page', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const viewport of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ] as const) {
    test(`${viewport.name} stays responsive and keyboard-operable`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installPublicRouteMocks(page);
      await page.goto('/card', { waitUntil: 'domcontentloaded' });

      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Your page, in your wallet.',
        })
      ).toBeVisible();
      const hero = page.getByTestId('marketing-section-hero');
      await expect(hero.getByRole('img')).toHaveCount(0);
      await expect(
        hero.getByText('Planned for Apple Wallet. Not out yet.', {
          exact: true,
        })
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Join the list', exact: true })
      ).toHaveAttribute('href', '#join-the-list');
      await expect(page.locator('#join-the-list')).toBeAttached();
      await expect(
        page.getByRole('heading', { name: 'Founder', exact: true })
      ).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: 'Creator', exact: true })
      ).toHaveCount(0);
      for (const section of ['hero', 'feature-layout', 'cta']) {
        await expect(
          page.getByTestId(`marketing-section-${section}`)
        ).toHaveCount(1);
      }
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: testInfo.outputPath(`card-${viewport.name}-viewport.png`),
        caret: 'initial',
      });
      await page.screenshot({
        path: testInfo.outputPath(`card-${viewport.name}-full.png`),
        fullPage: true,
        caret: 'initial',
      });
      await expect(
        page.getByRole('img', { name: 'Scan to preview' })
      ).toBeVisible();
      await expect(
        page.locator('#how-it-works [data-real-capture="profile"]')
      ).toBeVisible();
      const overflows = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('main *'))
          // clientWidth is always 0 for inline boxes; Firefox still reports
          // their text scrollWidth, so only block-level boxes can overflow.
          .filter(
            element =>
              getComputedStyle(element).display !== 'inline' &&
              element.scrollWidth > element.clientWidth + 1
          )
          .map(element => element.tagName)
          .slice(0, 5)
      );
      expect(overflows).toEqual([]);

      const join = hero.getByRole('link', { name: 'Join the list' });
      await join.focus();
      await expect(join).toBeFocused();
      await join.press('Enter');
      await expect(page).toHaveURL(/#join-the-list$/);
      const form = page.locator('#join-the-list');
      await expect(form).toBeInViewport();
      await page.keyboard.press('Tab');
      const email = form.locator('input[type=email]');
      await expect(email).toBeFocused();
      await email.fill('ivo@example.com');
      await email.press('Tab');
      await expect(
        form.getByRole('button', { name: 'Join the list' })
      ).toBeFocused();
      const accessibility = await new AxeBuilder({ page })
        .options(wcag22AaAxeOptions())
        .analyze();
      expect(accessibility.violations).toEqual([]);
    });
  }
});
