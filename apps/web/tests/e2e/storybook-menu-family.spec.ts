import { expect, type Page, test } from '@playwright/test';

/**
 * Every menu a signed-in artist meets, opened from its real component and
 * photographed at one size. One family, so a second menu look shows up as a
 * difference between neighbours (JOV-17352, JOV-9033).
 */

const STORYBOOK_THEME_STORAGE_KEY = 'jovie-theme-storybook';
const REGION = { x: 0, y: 0, width: 400, height: 420 } as const;

type Opener = 'click' | 'contextmenu';

const MENUS: readonly { story: string; opener: Opener }[] = [
  { story: 'row-actions', opener: 'click' },
  { story: 'overflow', opener: 'click' },
  { story: 'toolbar-select', opener: 'click' },
  { story: 'form-select', opener: 'click' },
  { story: 'table-filter', opener: 'click' },
  { story: 'chat-thread', opener: 'contextmenu' },
  { story: 'genres', opener: 'click' },
  { story: 'display', opener: 'click' },
];

async function openMenu(page: Page, story: string, opener: Opener) {
  await page.addInitScript(
    ({ key, value }) => globalThis.localStorage.setItem(key, value),
    { key: STORYBOOK_THEME_STORAGE_KEY, value: 'dark' }
  );
  await page.goto(
    `/iframe.html?id=verification-menufamily--${story}&viewMode=story`,
    { waitUntil: 'domcontentloaded' }
  );
  const trigger = page
    .locator('#storybook-root button, #storybook-root [role="combobox"]')
    .first();
  await expect(trigger).toBeVisible({ timeout: 60_000 });
  await trigger.click({ button: opener === 'contextmenu' ? 'right' : 'left' });
  const menu = page
    .locator('[role="menu"], [role="listbox"], [data-testid="popover-content"]')
    .first();
  await expect(menu).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test.describe('menu family', () => {
  for (const { story, opener } of MENUS) {
    test(`${story} open`, async ({ page }) => {
      await openMenu(page, story, opener);
      await expect(page).toHaveScreenshot(`${story}.png`, { clip: REGION });
    });
  }
});
