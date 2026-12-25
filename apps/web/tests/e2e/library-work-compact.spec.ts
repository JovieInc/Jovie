import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [320, 390]) {
  test(`Work keeps its title and search readable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 860 });
    const response = await page.goto('/renders/surfaces/library-work', {
      waitUntil: 'domcontentloaded',
    });
    expect(response?.status()).toBe(200);

    const work = page.getByTestId('library-work-render-fixture');
    const title = work.getByText('Paper Satellites', { exact: true });
    const search = work.getByRole('searchbox', { name: 'Search Work' });
    await expect(title).toBeVisible();
    await expect(search).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const titleFits = await title.evaluate(label => {
      const { right } = label.getBoundingClientRect();
      return label.scrollWidth <= label.clientWidth && right <= innerWidth;
    });
    expect(
      titleFits,
      'The first item title should fit in the phone viewport'
    ).toBe(true);

    const searchFits = await search.evaluate(input => {
      const { left, right } = input.getBoundingClientRect();
      return left >= 0 && right <= innerWidth;
    });
    expect(
      searchFits,
      'The search field should fit in the phone viewport'
    ).toBe(true);
  });
}

test('Work keeps all stages and filters visible beside an open song at 1369px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1369, height: 860 });
  await page.goto('/renders/surfaces/library-work');
  const work = page.getByTestId('library-work-render-fixture');
  // This fixture mounts the inspector but omits the shell's left navigation.
  await expect(
    work.getByTestId('library-view-mode-slider-thumb')
  ).toBeVisible();
  await work.evaluate(node => {
    node.style.marginInlineStart = 'var(--app-shell-sidebar-width)';
  });
  await expect(work.getByRole('radio', { name: 'Table View' })).toBeVisible();
  await work.getByText('Night Ferry', { exact: true }).click();
  await expect(
    page
      .getByTestId('library-work-render-inspector')
      .getByText('Night Ferry', { exact: true })
      .first()
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const stages = work.getByTestId('library-stage-tabs');
  for (const name of ['All', 'Ideas', 'In Progress', 'Out']) {
    await expect(stages.getByRole('tab', { name, exact: true })).toBeInViewport(
      { ratio: 1 }
    );
  }
  await expect(
    work.getByRole('button', { name: /show filters/i })
  ).toBeInViewport({ ratio: 1 });
  const photos = work.getByRole('link', {
    name: 'Approved Photos',
    exact: true,
  });
  await expect(photos).toBeVisible();
  await expect(photos).toHaveAccessibleName('Approved Photos');
  await expect(photos).toHaveAttribute('title', 'Approved Photos');
  await expect(photos.getByText('Approved Photos')).toHaveCSS('width', '1px');
  const menu = work.getByRole('button', { name: 'Sort and View' });
  const stageBox = await stages.boundingBox();
  const menuBox = await menu.boundingBox();
  if (!stageBox || !menuBox) throw new Error('Missing toolbar controls');
  expect(menuBox.y).toBeLessThan(stageBox.y + stageBox.height);
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Grid View' })).toBeVisible();
});
