import { expect, type Page, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();

/**
 * JOV-16959: the global rail icons sit at one x/y on every screen and in both
 * modes. Open, folded and contextual (Tasks) Jovie sidebars must draw each
 * icon at the same point, and every workspace (Jovie and Ovie) shares the same
 * icon column and first row. A layout that moves any icon fails here.
 */
const JOVIE_SCREENS = ['dashboard', 'folded', 'contextual-index'] as const;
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
    const width = Number.parseFloat(
      getComputedStyle(root).getPropertyValue('--sidebar-width-icon')
    );
    const magnifier = root
      .querySelector('[data-sidebar-search-row] svg')
      ?.getBoundingClientRect();
    return {
      icons,
      column: width / 2,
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
