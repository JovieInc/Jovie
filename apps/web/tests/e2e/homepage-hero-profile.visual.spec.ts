import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`the first homepage picture fills its frame at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const frame = page.locator('.hv3-rig--hero .hv3-window');
    const image = frame.locator('img');
    await expect(image).toBeVisible();
    await image.evaluate((img: HTMLImageElement) => img.decode());
    const picture = await image.evaluate((img: HTMLImageElement) => ({
      src: decodeURIComponent(img.currentSrc),
      naturalWidth: img.naturalWidth,
      fit: getComputedStyle(img).objectFit,
      width: img.getBoundingClientRect().width,
      height: img.getBoundingClientRect().height,
    }));
    const bounds = await frame.boundingBox();
    if (!bounds) throw new Error('Missing homepage picture frame');
    expect(picture.naturalWidth).toBeGreaterThan(0);
    expect(picture.fit).toBe('cover');
    expect(picture.width).toBeCloseTo(bounds.width, 0);
    expect(picture.height).toBeCloseTo(bounds.height, 0);
    if (viewport.width === 390) {
      expect(picture.src).toContain('/product-screenshots/profile-phone.png');
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
      expect(bounds.width).toBeGreaterThanOrEqual(350);
    } else {
      expect(picture.src).toContain(
        '/product-screenshots/releases-dashboard-full.png'
      );
      await expect(
        page.locator('.hv3-rig--hero .hv3-lift--page')
      ).toBeVisible();
    }
    await testInfo.attach('homepage', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });
}
