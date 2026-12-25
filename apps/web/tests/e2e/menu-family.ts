import { expect, type Page } from '@playwright/test';

/**
 * Every menu a signed-in artist meets, opened from its real component and
 * photographed at one size. One family, so a second menu look shows up as a
 * difference between neighbours (JOV-17352, JOV-9033).
 */

const STORYBOOK_THEME_STORAGE_KEY = 'jovie-theme-storybook';
export const REGION = { x: 0, y: 0, width: 400, height: 420 } as const;

type Opener = 'click' | 'contextmenu';

export const MENUS: readonly { story: string; opener: Opener }[] = [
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
  const menu = page.locator(
    '[role="menu"]:visible, [role="listbox"]:visible, [data-testid="popover-content"]:visible'
  );
  await expect(menu).toBeVisible();
  const rows =
    story === 'display'
      ? menu.getByRole('switch').locator('..')
      : menu.locator(
          '[role^="menuitem"], [role="option"], [data-testid="genre-picker-option"]'
        );
  await expect(rows.first()).toBeVisible();
  await page.mouse.move(REGION.width, REGION.height);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return { menu, rows };
}

export async function verifyMenu(page: Page, story: string, opener: Opener) {
  const { menu, rows } = await openMenu(page, story, opener);
  await expect(menu).toHaveCSS('border-radius', '16px');
  await expect(menu).toHaveCSS('padding', '4px');
  const geometry = await rows.evaluateAll(elements =>
    elements.map(el => [
      el.getBoundingClientRect().height,
      getComputedStyle(el).borderRadius,
    ])
  );
  expect(geometry.length).toBeGreaterThan(0);
  expect(geometry).toEqual(geometry.map(() => [32, '12px']));
}
