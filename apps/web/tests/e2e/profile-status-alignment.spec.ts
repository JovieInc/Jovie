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
