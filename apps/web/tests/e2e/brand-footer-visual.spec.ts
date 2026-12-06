import { expect, test } from '@playwright/test';

for (const width of [390, 1440]) {
  test(`the brand footer link fits at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto('/brand', {
      waitUntil: 'domcontentloaded',
    });

    expect(response?.status()).toBe(200);
    const footer = page.getByTestId('marketing-footer');
    const brandLink = footer.getByRole('link', { name: 'Brand', exact: true });
    await expect(brandLink).toHaveAttribute('href', '/brand');
    await brandLink.scrollIntoViewIfNeeded();
    await expect(brandLink).toBeInViewport({ ratio: 1 });

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasHorizontalOverflow).toBe(false);

    await testInfo.attach(`brand-footer-${width}`, {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  });
}
