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
      column:
        Number.parseFloat(
          getComputedStyle(root).getPropertyValue('--sidebar-width-icon')
        ) / 2,
      wordLeft: word ? word.left - origin : null,
      markCenter: mark ? mark.left + mark.width / 2 - origin : null,
      brands: el.querySelectorAll('[data-brand-variant]').length,
    };
  });
}

test('footer logo names Jovie open, folds to the mark on the icon column', async ({
  page,
}) => {
  const open = await readFooterLogo(page, 'dashboard');
  expect(open.markCenter, 'open hides the mark').toBeNull();
  expect(open.wordLeft, 'open wordmark').not.toBeNull();
  expect(Math.round(open.wordLeft!)).toBe(Math.round(open.column) - 8);

  const folded = await readFooterLogo(page, 'folded');
  expect(folded.wordLeft, 'folded hides the wordmark').toBeNull();
  expect(Math.round(folded.markCenter!)).toBe(Math.round(folded.column));

  const ovie = await readFooterLogo(page, 'operator');
  expect(ovie.wordLeft, 'Ovie keeps its own mark').toBeNull();
  expect(ovie.brands).toBe(1);
  expect(Math.round(ovie.markCenter!)).toBe(Math.round(ovie.column));
});
