import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { setTestAuthBypassSession } from '../helpers/auth';

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeAll(() => {
  if (process.env.E2E_USE_TEST_AUTH_BYPASS !== '1') {
    throw new Error('Profile table certification requires the QA persona');
  }
});

for (const width of [320, 390]) {
  test(`Profile table contains its header at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await setTestAuthBypassSession(page, 'creator-ready');
    await page.goto(
      `/api/dev/test-auth/enter?persona=creator-ready&redirect=${encodeURIComponent(APP_ROUTES.PRESENCE)}`,
      { waitUntil: 'domcontentloaded' }
    );
    await expect(page).toHaveURL(url => url.pathname === APP_ROUTES.PRESENCE);
    const table = page.getByTestId('profiles-workspace').getByRole('table');
    const heading = table.getByRole('columnheader', { name: /profile/i });
    // Streaming can expose the table's semantics while the visible shell
    // still shows a loading frame. Measure only after the cell has a box.
    await expect
      .poll(async () => (await heading.boundingBox())?.width ?? 0)
      .toBeGreaterThan(0);
    await page.evaluate(() => document.fonts.ready);
    const measure = () =>
      heading.evaluate(cell => {
        const table = cell.closest('table');
        if (!table?.parentElement) throw new Error('Missing profile table');
        const range = document.createRange();
        const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        for (let node = text.nextNode(); node; node = text.nextNode()) {
          if (node.textContent?.trim() === 'Profile') {
            range.selectNodeContents(node);
            break;
          }
        }
        const label = range.getBoundingClientRect();
        const column = cell.getBoundingClientRect();
        const scrollArea = table.parentElement;
        return {
          labelRendered: label.width > 0,
          clipsLabel: label.right > column.right + 1,
          horizontalOverflow:
            scrollArea.scrollWidth - scrollArea.clientWidth > 1,
        };
      });
    await expect.poll(measure, { timeout: 15_000 }).toEqual({
      labelRendered: true,
      clipsLabel: false,
      horizontalOverflow: false,
    });
  });
}

test('compact Profile keeps every visible status line inside its cell', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/renders/surfaces/presence-connections');
  const fixture = page.getByTestId('presence-connections-render-fixture');
  const statuses = fixture
    .getByText(/^(Connected|Stale)$/)
    .filter({ visible: true });
  await expect(statuses).toHaveCount(12);
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      statuses.evaluateAll(
        labels =>
          labels.filter(label => {
            const cell = label.closest('[data-table-cell-content="stable"]');
            if (!cell) return true;
            const text = document.createRange();
            text.selectNodeContents(label);
            const bounds = text.getBoundingClientRect();
            const clip = cell.getBoundingClientRect();
            return bounds.height === 0 || bounds.bottom > clip.bottom + 1;
          }).length
      )
    )
    .toBe(0);
});
