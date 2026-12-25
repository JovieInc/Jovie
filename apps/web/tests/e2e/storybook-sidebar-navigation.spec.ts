import { expect, type Page, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellStory,
} from './utils/shell-navigation';

configureShellNavigation();
test.use({ viewport: { width: 1512, height: 949 } });

async function sidebar(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=organisms-unifiedsidebar--${story}&viewMode=story`,
    { waitUntil: 'domcontentloaded' }
  );
  await expect(page.locator('[data-shell-rail-motion="left"]')).toBeVisible({
    timeout: 60_000,
  });
  await waitForShellStory(page);
  await page.screenshot({ path: test.info().outputPath(story + '.png') });
}

test('Settings has only the lower Back to App link', async ({ page }) => {
  await sidebar(page, 'settings');
  const back = page.getByRole('link', { name: 'Back to App', exact: true });
  await expect(back).toHaveCount(1);
  await expect(page.locator('[data-sidebar-brand-row]')).not.toContainText(
    'Back to App'
  );
});

test('Search starts on the navigation label column without a list', async ({
  page,
}) => {
  await sidebar(page, 'dashboard');
  const left = (text: string) =>
    page
      .locator('[data-shell-rail-motion="left"]')
      .getByText(text, { exact: true })
      .first()
      .evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect().left;
      });
  expect(
    Math.abs((await left('Search')) - (await left('Work')))
  ).toBeLessThanOrEqual(1);
});

test('Home alone lights up on click while Chat is still current', async ({
  page,
}) => {
  await sidebar(page, 'chat');
  const chat = page.locator('a[data-navigation-item-id="chat"]');
  await expect(chat).toHaveAttribute('aria-current', 'page');
  const active = page.locator(
    '[data-navigation-item-id].bg-sidebar-accent-active'
  );
  await expect(active).toHaveAttribute('data-navigation-item-id', 'chat');
  const home = page
    .locator('a[data-navigation-item-id="home"]')
    .filter({ hasText: 'Home' });
  await home.click();
  await page.screenshot({ path: test.info().outputPath('pending.png') });
  expect(
    await active.evaluateAll(rows =>
      rows.map(row => row.getAttribute('data-navigation-item-id'))
    )
  ).toEqual(['home']);
  await expect(chat).toHaveAttribute('aria-current', 'page');
});
