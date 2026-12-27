import { expect, type Locator, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellLayout,
} from './utils/shell-navigation';

configureShellNavigation();

function readRowStyle(row: Locator) {
  return row.evaluate(element => {
    const { x, width, height } = element.getBoundingClientRect();
    const { paddingInline, borderRadius, fontSize, fontWeight } =
      getComputedStyle(element);
    return {
      x,
      width,
      height,
      paddingInline,
      borderRadius,
      fontSize,
      fontWeight,
    };
  });
}

for (const theme of ['light', 'dark']) {
  test(`Pen rail Chat matches nav geometry and stays ghosted in ${theme}`, async ({
    page,
  }) => {
    await page.addInitScript(
      value => localStorage.setItem('jovie-theme-storybook', value),
      theme
    );
    await page.goto(
      '/iframe.html?id=organisms-unifiedsidebar--dashboard&viewMode=story'
    );
    const nav = page.getByRole('navigation', { name: 'Dashboard Navigation' });
    const chat = nav.getByRole('link', { name: 'Chat', exact: true });
    const work = nav.locator('[data-navigation-item-id="library"]');

    await expect(chat).toBeVisible();
    const expanded = await readRowStyle(work);
    expect(expanded.height).toBe(28);
    expect(await readRowStyle(chat)).toEqual(expanded);
    await expect(chat).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

    await chat.hover();
    await expect(chat).toHaveAttribute('aria-expanded', 'true');
    await expect(chat).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(chat).toHaveCSS(
      'box-shadow',
      /^rgba?\(.*\) 0px 0px 0px 1px inset$/
    );
    expect(await readRowStyle(chat)).toEqual(expanded);

    await page
      .getByRole('button', { name: 'Collapse sidebar', exact: true })
      .click();
    // An unpinned sidebar hides completely: no icon rail stays behind.
    await expect(page.locator('#shell-left-rail')).toHaveAttribute('inert', '');
    await expect(work).toBeHidden();
    await expect(chat).toBeHidden();

    await page
      .getByRole('button', { name: 'Expand sidebar', exact: true })
      .click();
    await expect(chat).toBeVisible();
    await waitForShellLayout(page);
    expect(await readRowStyle(work)).toEqual(expanded);
    expect(await readRowStyle(chat)).toEqual(expanded);
  });
}
