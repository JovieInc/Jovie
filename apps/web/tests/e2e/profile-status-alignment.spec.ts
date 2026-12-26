import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test('Profile status text shares its heading edge and row center', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1369, height: 860 });
  await page.goto('/renders/surfaces/presence-connections', {
    waitUntil: 'domcontentloaded',
  });
  const table = page
    .getByTestId('presence-connections-render-fixture')
    .getByRole('table');
  const heading = table.getByText('Status', { exact: true });
  const labels = table
    .getByText(/^(Stale|Connected)$/)
    .filter({ visible: true });
  await expect(labels).toHaveCount(12);
  await page.evaluate(() => document.fonts.ready);
  const left = await heading.evaluate(
    node => node.getBoundingClientRect().left
  );
  const offsets = await labels.evaluateAll(
    (nodes, edge) =>
      nodes.map(node => {
        const row = node.closest('tr');
        if (!row) throw new Error('Status outside its row');
        const line = row.getBoundingClientRect();
        const text = node.getBoundingClientRect();
        return Math.max(
          Math.abs(text.left - edge),
          Math.abs(text.y + text.height / 2 - line.y - line.height / 2)
        );
      }),
    left
  );
  expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
});

test('Profile leaves room for service names and aligns its heading on phones', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/renders/surfaces/presence-connections');
  const workspace = page.getByTestId('presence-connections-render-fixture');
  const table = workspace.getByRole('table');
  await expect(
    workspace.getByRole('button', { name: 'Add profile' })
  ).toBeVisible();
  await expect(
    workspace.getByRole('button', { name: /Review suggestions/ })
  ).toHaveCount(0);
  for (const name of [
    'Photo',
    'Service',
    'Status',
    'Spotify',
    'NetEase Music',
    'Amazon Music',
  ]) {
    const label = table.getByText(name, { exact: true }).first();
    await expect(label).toBeVisible();
    expect(
      await label.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
    ).toBe(true);
  }
  for (const name of ['Checked', 'Handle'])
    await expect(table.getByText(name, { exact: true })).toBeHidden();
  expect(
    await table.evaluate(el => el.getBoundingClientRect().right)
  ).toBeLessThanOrEqual(390);
});

for (const width of [1440, 1470, 2560]) {
  test(`Profile keeps fixed columns anchored to the rail at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 920 });
    await page.goto('/renders/surfaces/presence-connections');
    const fixture = page.getByTestId('presence-connections-render-fixture');
    const table = fixture.getByRole('table');
    const row = table.locator('tbody tr').first();
    // Radix hides the background from accessibility queries while the menu is open.
    const menus = fixture.locator('tbody button[aria-label^="Actions for"]');
    await expect(menus.first()).toHaveCSS('opacity', '0');
    await row.hover();
    const edges = await fixture.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      const row = node.querySelector('tbody tr')?.getBoundingClientRect();
      return [row && row.left - bounds.left, row && bounds.right - row.right];
    });
    expect(edges).toEqual([0, 0]);
    await expect(menus.first()).toHaveCSS('opacity', '1');
    await expect(menus.nth(1)).toHaveCSS('opacity', '0');
    await page.evaluate(() => document.fonts.ready);
    const initial = await table.evaluate(node => {
      const read = () => {
        const box = node.getBoundingClientRect();
        const columns = Array.from(node.querySelectorAll('thead th')).filter(
          th => th.getBoundingClientRect().width > 0
        );
        return [
          box.width,
          columns[0].getBoundingClientRect().left - box.left,
          columns[1].getBoundingClientRect().left - box.left,
          columns[2].getBoundingClientRect().left - box.left,
          ...columns
            .slice(3)
            .map(th => box.right - th.getBoundingClientRect().left),
        ];
      };
      const frames = [read()];
      const observer = new ResizeObserver(() => frames.push(read()));
      observer.observe(node);
      Object.assign(node, {
        sampleFrames: () => {
          observer.disconnect();
          return [...frames, read()];
        },
      });
      return frames[0];
    });
    await row.click();
    await page.mouse.move(1, 1);
    await expect(fixture.getByTestId('app-shell-right-rail')).toBeVisible();
    await expect
      .poll(() => table.evaluate(node => node.getBoundingClientRect().width))
      .toBeLessThan(initial[0] - 100);
    await fixture.evaluate(async node => {
      await Promise.allSettled(
        node
          .getAnimations({ subtree: true })
          .filter(
            animation =>
              animation.effect?.getComputedTiming().iterations !== Infinity
          )
          .map(animation => animation.finished)
      );
    });
    const frames = await table.evaluate(node =>
      (node as HTMLElement & { sampleFrames: () => number[][] }).sampleFrames()
    );
    expect(initial.length).toBeGreaterThanOrEqual(4);
    for (const frame of frames) {
      expect(frame).toHaveLength(initial.length);
      for (let i = 1; i < initial.length; i++)
        expect(Math.abs(frame[i] - initial[i])).toBeLessThanOrEqual(1);
    }
    await expect(menus.first()).toHaveCSS('opacity', '1');
    await menus.nth(1).focus();
    await expect(menus.nth(1)).toHaveCSS('opacity', '1');
    await menus.nth(1).press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(menus.nth(1)).toHaveCSS('opacity', '1');
  });
}

test.describe('Profile on touch devices', () => {
  test.use({ hasTouch: true });
  test('keeps row menus visible without hover', async ({ page }) => {
    await page.goto('/renders/surfaces/presence-connections');
    const menus = page.getByRole('button', { name: /^Actions for/ });
    await expect(menus.first()).toHaveCSS('opacity', '1');
    await expect(menus.last()).toHaveCSS('opacity', '1');
  });
});
