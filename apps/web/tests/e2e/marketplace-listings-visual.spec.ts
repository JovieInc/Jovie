import { expect, test } from '@playwright/test';
import { SCREENSHOT_VIEWPORTS } from '@/lib/screenshots/registry';

for (const viewport of ['desktop', 'mobile'] as const) {
  test(`marketplace discovery from Developers on ${viewport}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(SCREENSHOT_VIEWPORTS[viewport]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const response = await page.goto('/developers');
    expect(response?.ok()).toBe(true);

    const link = page.getByRole('link', { name: 'Marketplace Listings' });
    await expect(link).toBeVisible();
    await link.scrollIntoViewIfNeeded();
    await testInfo.attach('marketplace-discovery', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });

    await link.click();
    await expect(page).toHaveURL(/\/developers\/agents#marketplace-listings$/);
    const listings = page.getByRole('region', { name: 'Marketplace Listings' });
    await expect(listings).toBeInViewport();
    await expect(listings.getByRole('listitem')).toHaveText([
      'ChatGPT',
      'Claude',
      'Grok',
      'Muse',
    ]);

    const metadata = listings.getByRole('link', {
      name: 'Marketplace offer metadata (JSON)',
    });
    await expect(metadata).toHaveAttribute(
      'href',
      '/developers/agents/offers.json'
    );
    await expect(metadata).toBeVisible();
    await testInfo.attach('marketplace-listings', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  });
}
