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
  { story: 'light-select', opener: 'click' },
  { story: 'action-shortcuts', opener: 'click' },
];

async function openMenu(page: Page, story: string, opener: Opener) {
  await page.addInitScript(
    ({ key, value }) => globalThis.localStorage.setItem(key, value),
    {
      key: STORYBOOK_THEME_STORAGE_KEY,
      value: story === 'light-select' ? 'light' : 'dark',
    }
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

export async function verifyMenu(
  page: Page,
  story: string,
  opener: Opener,
  capture?: () => Promise<void>
) {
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
  await capture?.();

  // Use the resolved surface foreground so this also exercises light mode.
  const primary = await menu.evaluate(el => getComputedStyle(el).color);
  const checked = menu.locator(
    '[data-state=checked][role=option], [data-selected=true], [role=menuitemradio][aria-checked=true]'
  );
  if (
    ['genres', 'form-select', 'light-select', 'toolbar-select'].includes(story)
  ) {
    await expect(checked.first()).toHaveCSS('color', primary);
    await expect(checked.first().locator('svg').last()).toHaveCSS(
      'color',
      primary
    );
  }
  if (story === 'genres') {
    const search = menu.getByRole('textbox');
    const field = await search.evaluate(input => {
      const icon = input.previousElementSibling?.getBoundingClientRect();
      if (!icon) throw new Error('Missing menu search icon');
      const start =
        input.getBoundingClientRect().left +
        Number.parseFloat(getComputedStyle(input).paddingLeft);
      return [icon.width, start - icon.right];
    });
    expect(field).toEqual([16, 8]);
  }
  if (story === 'action-shortcuts') {
    const end = await rows.first().evaluate(row => {
      const shortcut = row.querySelector('kbd');
      if (!shortcut) throw new Error('Missing menu shortcut');
      return (
        row.getBoundingClientRect().right -
        shortcut.getBoundingClientRect().right
      );
    });
    expect(end).toBe(10);
  }
  if (story === 'row-actions') {
    await page.keyboard.press('ArrowDown');
    await expect(rows.first()).toBeFocused();
    await expect(rows.first()).toHaveCSS('color', primary);
    await expect(rows.first().locator('svg')).toHaveCSS('color', primary);
    const danger = rows.last();
    const red = await danger.evaluate(el => getComputedStyle(el).color);
    expect(red).not.toBe(primary);
    await danger.hover();
    await expect(danger).toHaveCSS('color', red);
    await expect(danger.locator('svg')).toHaveCSS('color', red);
  }
  const hovered = rows.nth(
    story === 'display' || story === 'chat-thread' ? 0 : 1
  );
  await hovered.hover();
  await expect(hovered).toHaveCSS('color', primary);
  if (story === 'row-actions')
    await expect(hovered.locator('svg')).toHaveCSS('color', primary);
}
