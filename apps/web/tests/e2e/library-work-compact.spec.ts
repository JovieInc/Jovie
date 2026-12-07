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
    const title = work.getByText('Summer Lights', { exact: true });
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
