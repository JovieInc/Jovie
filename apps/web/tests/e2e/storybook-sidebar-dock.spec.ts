import { expect, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellLayout,
} from './utils/shell-navigation';

configureShellNavigation();

const combinations = [
  ['empty', []],
  ['whats-new-only', ['whats-new']],
  ['update-only', ['update']],
  ['update-and-whats-new', ['update']],
  ['all-three', ['update']],
  ['with-install', ['whats-new']],
  ['collapsed', []],
  ['collapsed-empty', []],
] as const;

test('every stack combination fits in light and dark with shared button faces and 44px hit targets', async ({
  page,
}) => {
  test.setTimeout(240_000);
  for (const [story, order] of combinations) {
    for (const theme of ['dark', 'light']) {
      await page.goto(
        `/iframe.html?id=shell-sidebardock--${story}${theme === 'light' ? '-light' : ''}&viewMode=story`
      );
      await expect(page.locator('[data-sidebar-dock]')).toHaveCount(1);
      await expect(page.locator('html')).toHaveClass(new RegExp(theme));
      const dock = page.locator('[data-sidebar-dock]');
      await expect(dock.locator('[data-dock-card]')).toHaveCount(order.length);
      await waitForShellLayout(page);
      expect(
        await dock
          .locator('[data-dock-card]')
          .evaluateAll(nodes =>
            nodes.map(node => node.getAttribute('data-dock-card'))
          )
      ).toEqual([...order]);
      expect(
        await dock.evaluate(node => node.scrollWidth <= node.clientWidth)
      ).toBe(true);
      for (const control of await dock.getByRole('button').all()) {
        // Panel rows are 32px. Morph buttons paint a compact 32px face
        // inside a native 44px target. Icon-only dismiss buttons are 28px.
        if ((await control.getAttribute('data-slot')) === 'inset-panel-row') {
          expect((await control.boundingBox())?.height).toBe(32);
          continue;
        }
        const morphFace = control.locator('[data-part="morph-surface"]');
        const face = (await morphFace.count()) ? morphFace : control;
        const iconOnly =
          (await control.getAttribute('data-size')) === 'icon-sm';
        expect((await face.boundingBox())?.height).toBe(iconOnly ? 28 : 32);
        const hitHeight = await control.evaluate(node =>
          Math.max(
            node.getBoundingClientRect().height,
            Number.parseFloat(getComputedStyle(node, '::before').height) || 0
          )
        );
        expect(hitHeight).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

test('dock changes preserve navigation coordinates and scroll', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=shell-sidebardock--with-install&viewMode=story'
  );
  const rail = page.locator('[data-dock-preview]');
  const anchor = rail.getByTestId('nav-anchor');
  await expect(rail.locator('[data-dock-card]')).toHaveCount(1);
  await expect(anchor).toBeVisible();
  await waitForShellLayout(page);
  const before = await anchor.boundingBox();
  expect(before).not.toBeNull();
  await rail.getByRole('button', { name: "Dismiss what's new" }).click();
  await expect(
    rail.getByRole('button', { name: "Dismiss what's new" })
  ).toHaveCount(0);
  await waitForShellLayout(page);
  expect(await anchor.boundingBox()).toEqual(before);
  await rail.getByRole('button', { name: 'Dismiss install' }).click();
  await expect(
    rail.getByRole('button', { name: 'Dismiss install' })
  ).toHaveCount(0);
  await waitForShellLayout(page);
  expect(await anchor.boundingBox()).toEqual(before);
  expect(await rail.locator('nav').evaluate(node => node.scrollTop)).toBe(0);
});

test('collapsed status stays on the working user menu and carries tooltip text', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=shell-sidebardock--collapsed&viewMode=story'
  );
  const rail = page.locator('[data-dock-preview]');
  await expect(rail.locator('[data-dock-card]')).toHaveCount(0);
  await expect(rail.locator('[data-dock-badge]')).toHaveCount(2);
  const user = rail.getByRole('button', {
    name: /Open user menu · Update available/,
  });
  await user.hover();
  await expect(page.getByRole('tooltip')).toContainText(
    "What's new: Your latest releases"
  );
  await user.click();
  await expect(page.getByRole('menu')).toBeVisible();
});

test('the update control owns its card: no dismiss, no collapse', async ({
  page,
}) => {
  for (const story of ['update-only', 'downloading', 'ready', 'update-error']) {
    await page.goto(
      `/iframe.html?id=shell-sidebardock--${story}&viewMode=story`
    );
    const card = page.locator('[data-dock-preview] [data-dock-card="update"]');
    await expect(card).toBeVisible();
    const slot = card.locator('[data-dock-update-slot]');
    await expect(slot.locator('[data-desktop-update-control]')).toBeVisible();
    await expect(card.getByRole('button')).toHaveCount(1);
  }
});
