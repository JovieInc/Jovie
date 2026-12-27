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

    if (width === 390) {
      await expect(
        work.getByRole('radio', { name: 'Table View' })
      ).toBeHidden();
      const add = work.getByRole('button', { name: 'Add', exact: true });
      const addBox = await add.boundingBox();
      const searchBox = await search.boundingBox();
      if (!addBox || !searchBox) throw new Error('Missing Work actions');
      expect(width - addBox.x - addBox.width).toBeLessThanOrEqual(12);
      expect(searchBox.width).toBeGreaterThan(140);
      await work.getByRole('button', { name: 'Display', exact: true }).click();
      const menu = page.getByRole('menu');
      await expect(menu.getByText('Table View')).toBeVisible();
      await expect(menu.getByText('More Columns')).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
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
  const menu = work.getByRole('button', { name: 'Display' });
  const stageBox = await stages.boundingBox();
  const menuBox = await menu.boundingBox();
  if (!stageBox || !menuBox) throw new Error('Missing toolbar controls');
  expect(menuBox.y).toBeLessThan(stageBox.y + stageBox.height);
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Grid View' })).toBeVisible();
  const menuPanel = page.getByRole('menu');
  await expect(menuPanel.getByText('Sort By')).toBeVisible();
  await expect(menuPanel.getByText('View', { exact: true })).toBeVisible();
  const edges = await Promise.all(
    ['Release Date', 'Title', 'Status', 'Providers', 'More Columns'].map(name =>
      menuPanel
        .getByText(name, { exact: true })
        .evaluate(node => node.getBoundingClientRect().left)
    )
  );
  expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(1);
  const columns = menuPanel.getByRole('menuitem', { name: 'More Columns' });
  await columns.click();
  await expect(columns).toHaveAttribute('data-selected', 'true');
  const dateCheck = await menuPanel
    .getByRole('menuitem', { name: 'Release Date' })
    .locator('svg')
    .boundingBox();
  const columnsCheck = await columns.locator('svg').boundingBox();
  if (!dateCheck || !columnsCheck) throw new Error('Missing selection checks');
  expect(Math.abs(dateCheck.x - columnsCheck.x)).toBeLessThanOrEqual(1);
});

test('Work reveals a bare copy icon without shifting the title', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1470, height: 860 });
  await page.goto('/renders/surfaces/library-work');
  const work = page.getByTestId('library-work-render-fixture');
  const title = work.getByText('Night Ferry', { exact: true });
  const copy = work.getByRole('button', {
    name: 'Copy share URL for Night Ferry',
    exact: true,
  });
  await expect(copy).toHaveCSS('opacity', '0');
  await page.evaluate(() => document.fonts.ready);
  const original = await title.boundingBox();
  expect(original?.width).toBeGreaterThan(800);
  await title.hover();
  await expect(copy).toHaveCSS('opacity', '1');
  await expect(copy).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await title.boundingBox()).toEqual(original);
  await page.mouse.move(0, 0);
  await expect(copy).toHaveCSS('opacity', '0');
  await copy.focus();
  await expect(copy).toHaveCSS('opacity', '1');
  expect(await title.boundingBox()).toEqual(original);
});

test.describe('Work on touch screens', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('the action menu keeps Copy Link reachable without hover', async ({
    page,
  }) => {
    await page.goto('/renders/surfaces/library-work');
    const row = page
      .getByRole('row')
      .filter({ has: page.getByText('Night Ferry', { exact: true }) });
    const actions = row.getByRole('button', { name: 'More actions' });
    await expect(actions).toBeInViewport();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(value: string) {
            document.body.dataset.copied = value;
          },
        },
      });
    });
    await actions.tap();
    await page.getByPlaceholder('Search actions').fill('Copy Link');
    await page.getByRole('menuitem', { name: /Smart Link .*Copy Link$/ }).tap();
    await expect(page.locator('body')).toHaveAttribute(
      'data-copied',
      /\/renders\/streams-latest$/
    );
  });
});
