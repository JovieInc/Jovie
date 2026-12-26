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
  const platform = table.getByText('Beatport', { exact: true }).first();
  const heading = table.getByText('Profile', { exact: true });
  await expect(heading).toBeVisible();
  await expect(platform).toBeVisible();
  const identity = table
    .locator('[data-table-cell-content="stable"]')
    .filter({ has: page.getByText('Beatport', { exact: true }) })
    .first();
  await expect(identity).toHaveCSS('display', 'flex');
  await page.evaluate(() => document.fonts.ready);
  const plus = workspace
    .getByRole('button', { name: 'Add Profile Or Site' })
    .locator('svg');
  const dots = table
    .getByRole('button', { name: /^Actions for/ })
    .first()
    .locator('svg');
  await expect(workspace.getByText('Add Profile', { exact: true })).toHaveCSS(
    'position',
    'absolute'
  );
  await expect(plus).toBeInViewport({ ratio: 1 });
  const plusBox = await plus.boundingBox();
  const dotsBox = await dots.boundingBox();
  if (!plusBox || !dotsBox) throw new Error('Missing profile controls');
  expect(plusBox.width).toBeGreaterThanOrEqual(14);
  expect(
    Math.abs(plusBox.x + plusBox.width / 2 - dotsBox.x - dotsBox.width / 2)
  ).toBeLessThanOrEqual(1);
  await expect(plus).toBeVisible();
  await expect(
    plus.evaluate(node => {
      const { left, top, width, height } = node.getBoundingClientRect();
      return (
        document
          .elementFromPoint(left + width / 2, top + height / 2)
          ?.closest('button') === node.closest('button')
      );
    })
  ).resolves.toBe(true);
  for (const name of ['Beatport', 'NetEase Music', 'Amazon Music']) {
    const service = table.getByText(name, { exact: true }).first();
    await expect(service).toBeVisible();
    expect(
      await service.evaluate(node => {
        const label = node.closest('[data-testid="presence-page-identity"]');
        if (!label) throw new Error('Missing service label');
        return (
          node.getBoundingClientRect().right <=
          label.getBoundingClientRect().right
        );
      }),
      name
    ).toBe(true);
  }
  await expect
    .poll(async () => {
      const [header, cell] = await Promise.all([
        heading.boundingBox(),
        identity.boundingBox(),
      ]);
      return header && cell ? Math.abs(header.x - cell.x) : Infinity;
    })
    .toBeLessThanOrEqual(1);
  await expect(
    workspace.getByRole('button', { name: 'Review Suggestions', exact: true })
  ).toBeVisible();
});

for (const width of [1440, 1470]) {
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
          ...columns
            .slice(1)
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
