import { expect, test } from '@playwright/test';

test('closing a table filter restores its trigger without changing selection', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=molecules-filters-tablefilterdropdown--keyboard-focus&viewMode=story'
  );
  const trigger = page.getByRole('button', { name: 'Filter', exact: true });
  await trigger.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('after-escape.png') });
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-pressed', 'true');
  await trigger.press('Enter');
  await page.getByRole('menuitem', { name: /^Status/ }).press('ArrowRight');
  await expect(
    page.getByRole('menuitemcheckbox', { name: /^Active/ })
  ).toBeChecked();
});

test.describe('narrow viewport with reduced motion', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('the last release pill returns focus to the surviving trigger', async ({
    page,
  }, testInfo) => {
    await page.goto(
      '/iframe.html?id=dashboard-releases-releasefilterdropdown--keyboard-focus&viewMode=story'
    );
    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
    });
    const trigger = page.getByRole('button', { name: /^Filter Releases/ });
    const groups = ['Release Type', 'Popularity', 'Label'];
    const getClearButton = (group: string) =>
      page.getByRole('button', { name: `Clear ${group} filter` });
    await expect(trigger).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('narrow-active-pills.png'),
    });
    for (const group of groups) {
      await expect(getClearButton(group)).toBeInViewport({ ratio: 1 });
    }
    const scrollBefore = await page.evaluate(() => [
      window.scrollX,
      window.scrollY,
    ]);
    for (const group of groups) {
      await getClearButton(group).press('Space');
      await expect(trigger).toBeFocused();
      await expect(trigger).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => [window.scrollX, window.scrollY])
      ).toEqual(scrollBefore);
    }
    await expect(trigger).toHaveAccessibleName('Filter Releases');
    await trigger.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.screenshot({
      path: testInfo.outputPath('narrow-after-clear.png'),
    });
  });
});

test('clearing all table filters closes the menu and restores its trigger', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=molecules-filters-tablefilterdropdown--keyboard-focus&viewMode=story'
  );
  const trigger = page.getByRole('button', { name: 'Filter', exact: true });
  await trigger.press('Enter');
  await page.keyboard.press('End');
  await expect(
    page.getByRole('menuitem', { name: 'Clear All Filters' })
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await page.screenshot({ path: testInfo.outputPath('after-clear-all.png') });
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-pressed', 'false');
});

test('clearing each release filter pill preserves a usable focus target', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=dashboard-releases-releasefilterdropdown--keyboard-focus&viewMode=story'
  );
  const trigger = page.getByRole('button', { name: /^Filter Releases/ });
  for (const group of ['Release Type', 'Popularity', 'Label']) {
    const clear = page.getByRole('button', { name: `Clear ${group} filter` });
    await clear.press('Enter');
    await expect(clear).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(
        `after-clear-${group.replaceAll(' ', '-')}.png`
      ),
    });
    await expect(trigger).toBeFocused();
  }
  await expect(trigger).toHaveAccessibleName('Filter Releases');
  await trigger.press('Enter');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});
