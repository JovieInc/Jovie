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

test('Profile leaves room for Beatport and aligns its heading on phones', async ({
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
  const { fits, edge } = await platform.evaluate(node => {
    const label = node.closest('[data-testid="presence-page-identity"]');
    const content = node.closest('[data-table-cell-content]');
    if (!label || !content) throw new Error('Missing identity cell');
    return {
      fits:
        node.getBoundingClientRect().right <=
        label.getBoundingClientRect().right,
      edge: content.getBoundingClientRect().left,
    };
  });
  expect(fits).toBe(true);
  const left = await heading.evaluate(
    node => node.getBoundingClientRect().left
  );
  expect(Math.abs(left - edge)).toBeLessThanOrEqual(1);
  await expect(
    workspace.getByRole('button', { name: 'Review Suggestions', exact: true })
  ).toBeVisible();
});
