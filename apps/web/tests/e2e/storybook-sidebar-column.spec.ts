import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();

test.use({ viewport: { width: 1126, height: 798 } });

for (const story of ['dashboard', 'admin-dashboard', 'composed-history']) {
  test(`${story} keeps the account mark, Chat and nav icons on one column`, async ({
    page,
  }) => {
    await page.goto(
      `/iframe.html?id=organisms-unifiedsidebar--${story}&viewMode=story`,
      { waitUntil: 'domcontentloaded' }
    );
    const nav = page.getByRole('navigation', { name: 'Dashboard Navigation' });
    await expect(nav).toBeVisible({ timeout: 60_000 });
    const create = nav.getByRole('link', { name: 'Chat', exact: true });
    await expect(create).toHaveCount(1);
    await expect(create).toContainText('Chat');
    await expect(nav.locator('[data-sidebar-search-slot]')).toHaveCount(0);
    const column = await page.evaluate(() => {
      const center = (el: Element | null) => {
        const box = el?.getBoundingClientRect();
        return box ? Math.round(box.left + box.width / 2) : Number.NaN;
      };
      const left =
        document
          .querySelector('[data-shell-rail-motion="left"]')
          ?.getBoundingClientRect().left ?? Number.NaN;
      const account = document.querySelector<HTMLElement>(
        '[data-sidebar-footer-trigger]'
      )!;
      const word = account
        .querySelector('.sidebar-footer-wordmark')
        ?.getBoundingClientRect();
      const rows = document.querySelectorAll(
        'nav[aria-label="Dashboard Navigation"] a[data-navigation-item-id]'
      );
      return {
        wordLeft: word?.width ? Math.round(word.left - left) : Number.NaN,
        icons: Array.from(rows, row => center(row.querySelector('svg')) - left),
      };
    });
    expect(column.icons.length).toBeGreaterThan(1);
    // Centred on the folded rail's 52px column so open, folded and contextual
    // sidebars share one icon anchor (JOV-16959).
    for (const icon of column.icons) expect(icon).toBe(26);
    // The open rail names Jovie: the wordmark starts on the icon column's
    // left edge (16px icon centred on 26), JOV-17949.
    expect(column.wordLeft).toBe(column.icons[0] - 8);
  });
}

for (const [story, selectedWorkspace] of [
  ['admin-dashboard', 'Jovie'],
  ['admin-operator', 'OV'],
] as const) {
  test(`${selectedWorkspace} footer account states at 1440px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(
      `/iframe.html?id=organisms-unifiedsidebar--${story}&viewMode=story`
    );
    const account = page.locator('[data-sidebar-footer-trigger]');
    const avatar = account.locator('.sidebar-footer-mark');
    const snapshot = async (state: string) => {
      await testInfo.attach(`${story}-account-${state}.png`, {
        body: await page.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
    };

    await expect(account).toHaveAccessibleName(/Open user menu/);
    await expect(account.locator('[class*="chevron"]')).toHaveCount(0);
    const logo = account.locator(
      selectedWorkspace === 'OV'
        ? '.sidebar-o-glyph'
        : '.sidebar-footer-wordmark'
    );
    await expect(logo).toBeVisible();
    await expect(account.locator('[data-brand-variant]')).toHaveCount(1);
    await expect(avatar).toHaveCSS('opacity', '0.38');
    const rest = await account.boundingBox();
    await snapshot('rest');

    await account.hover();
    await expect(avatar).toHaveCSS('opacity', '1');
    expect(await account.boundingBox()).toEqual(rest);
    await snapshot('hover');

    await page.mouse.move(0, 0);
    await page.keyboard.press('Tab');
    await account.focus();
    await expect(account).toBeFocused();
    await expect(avatar).toHaveCSS('opacity', '1');
    await snapshot('focus-visible');

    await account.press('Enter');
    await expect(account).toHaveAttribute('aria-expanded', 'true');
    await expect(avatar).toHaveCSS('opacity', '1');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: /^Open profile for / })
    ).toBeVisible();
    await snapshot('open');

    const switchWorkspace = page.getByRole('menuitem', {
      name: 'Switch Workspace',
      exact: true,
    });
    await expect(switchWorkspace).toBeVisible();
    await switchWorkspace.focus();
    await switchWorkspace.press('ArrowRight');
    const selected = menu.getByRole('menuitem', {
      name: selectedWorkspace,
      exact: true,
    });
    await expect(selected).toBeVisible({ timeout: 15_000 });
    await expect(selected).toHaveAttribute('data-selected', 'true');
    await expect(selected).toBeDisabled();
  });
}
