import { expect, type Page, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();

/**
 * JOV-16959: the global rail icons sit at one x/y on every screen when visible.
 * Open and contextual (Tasks) Jovie sidebars must draw each
 * icon at the same point, and every workspace (Jovie and Ovie) shares the same
 * icon column and first row. A layout that moves any icon fails here.
 */
const JOVIE_SCREENS = ['dashboard', 'contextual-index'] as const;
const OVIE_SCREENS = ['operator'] as const;

type IconPoints = Record<string, readonly [number, number]>;

async function readIcons(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=organisms-unifiedsidebar--${story}&viewMode=story`,
    { waitUntil: 'domcontentloaded' }
  );
  const rail = page.locator('[data-shell-rail-motion="left"]');
  await expect(rail).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-sidebar-search-row]')).toHaveCount(1);
  if (story === 'contextual-index') {
    const column = rail.locator('[data-sidebar-contextual-rail]');
    await expect(
      column.getByRole('link', { name: 'Home', exact: true })
    ).toBeVisible();
    await expect(column).toHaveCSS('width', '52px');
    await expect(column).not.toHaveAttribute('data-collapsible');
    await expect(rail).toHaveCSS('width', '244px');
    await expect(rail.locator('[data-sidebar-contextual-list]')).toBeVisible();
  }
  await expect(
    rail.locator('[data-navigation-item-id] svg').first()
  ).toBeVisible();
  return page.evaluate(() => {
    const root = document.querySelector('[data-shell-rail-motion="left"]')!;
    const origin = root.getBoundingClientRect();
    const icons: Record<string, [number, number]> = {};
    for (const link of root.querySelectorAll('[data-navigation-item-id]')) {
      const glyph = link.querySelector('svg');
      const box = glyph?.getBoundingClientRect();
      if (!box?.width) continue;
      icons[link.getAttribute('data-navigation-item-id')!] = [
        Math.round(box.left + box.width / 2 - origin.left),
        Math.round(box.top + box.height / 2 - origin.top),
      ];
    }
    const magnifier = root
      .querySelector('[data-sidebar-search-row] svg')
      ?.getBoundingClientRect();
    return {
      icons,
      column: 26,
      magnifierX: magnifier
        ? Math.round(magnifier.left + magnifier.width / 2 - origin.left)
        : Number.NaN,
    };
  });
}

test.use({ viewport: { width: 1440, height: 900 } });

test('global rail icons never move between screens or modes', async ({
  page,
}) => {
  const jovie: IconPoints[] = [];
  const firstRows: number[] = [];
  const xs = new Set<number>();
  for (const story of [...JOVIE_SCREENS, ...OVIE_SCREENS]) {
    const { icons, column, magnifierX } = await readIcons(page, story);
    if (story === 'operator') {
      const create = page.getByRole('button', {
        name: 'New List',
        exact: true,
      });
      await expect(create).toBeVisible();
      await create.focus();
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('textbox', { name: 'New List Name' })
      ).toBeFocused();
    }
    expect(Object.keys(icons).length, story).toBeGreaterThan(3);
    expect(magnifierX, `${story} search magnifier`).toBe(Math.round(column));
    for (const [x] of Object.values(icons)) xs.add(x);
    firstRows.push(Math.min(...Object.values(icons).map(([, y]) => y)));
    if ((JOVIE_SCREENS as readonly string[]).includes(story)) jovie.push(icons);
    expect([...xs], `${story} icon column`).toEqual([Math.round(column)]);
  }
  for (const icons of jovie.slice(1)) expect(icons).toEqual(jovie[0]);
  expect(new Set(firstRows).size).toBe(1);
});

async function readFooterLogo(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=organisms-unifiedsidebar--${story}&viewMode=story`,
    { waitUntil: 'domcontentloaded' }
  );
  const trigger = page.locator('[data-sidebar-footer-logo]');
  await expect(trigger).toBeVisible({ timeout: 60_000 });
  return trigger.evaluate(el => {
    const root = el.closest('[data-shell-rail-motion="left"]')!;
    const origin = root.getBoundingClientRect().left;
    const shown = (node: Element | null) => {
      const box = node?.getBoundingClientRect();
      return box?.width ? box : null;
    };
    const word = shown(el.querySelector('.sidebar-footer-wordmark'));
    const mark = shown(el.querySelector('.sidebar-o-glyph'));
    return {
      column: 26,
      wordLeft: word ? word.left - origin : null,
      markCenter: mark ? mark.left + mark.width / 2 - origin : null,
      brands: el.querySelectorAll('[data-brand-variant]').length,
    };
  });
}

test('footer logo names Jovie open, leaves no mark when hidden', async ({
  page,
}) => {
  const open = await readFooterLogo(page, 'dashboard');
  expect(open.markCenter, 'open hides the mark').toBeNull();
  expect(open.wordLeft, 'open wordmark').not.toBeNull();
  expect(Math.round(open.wordLeft!)).toBe(Math.round(open.column) - 8);

  await page.goto(
    '/iframe.html?id=organisms-unifiedsidebar--folded&viewMode=story'
  );
  const folded = page.locator('#shell-left-rail');
  await expect(folded).toHaveAttribute('inert', '');
  await expect(folded).toBeHidden();
  await expect(folded.locator('[data-sidebar-footer-logo]')).toBeHidden();
  await expect(folded.locator('[data-navigation-item-id]:visible')).toHaveCount(
    0
  );

  const ovie = await readFooterLogo(page, 'operator');
  expect(ovie.wordLeft, 'Ovie keeps its own mark').toBeNull();
  expect(ovie.brands).toBe(1);
  expect(Math.round(ovie.markCenter!)).toBe(Math.round(ovie.column));
});
