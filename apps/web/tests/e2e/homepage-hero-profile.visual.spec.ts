import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
  { width: 2560, height: 900 },
]) {
  test(`the first homepage picture fills its frame at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const frame = page.locator("[data-pen-section='hero'] .home-profile");
    const image = frame.getByRole('img', {
      name: /Ivo Lindqvist.*Night Ferry/,
    });
    await expect(image).toBeVisible();
    await image.evaluate((img: HTMLImageElement) => img.decode());
    const picture = await image.evaluate((img: HTMLImageElement) => ({
      src: decodeURIComponent(img.currentSrc),
      naturalWidth: img.naturalWidth,
      fit: getComputedStyle(img).objectFit,
      x: img.getBoundingClientRect().x,
      y: img.getBoundingClientRect().y,
      width: img.getBoundingClientRect().width,
      height: img.getBoundingClientRect().height,
    }));
    const bounds = await frame.boundingBox();
    if (!bounds) throw new Error('Missing homepage picture frame');
    expect(picture.naturalWidth).toBeGreaterThan(0);
    expect(picture.fit).toBe('cover');
    expect(picture.src).toContain('/img/homepage-story/profile-blue.webp');
    expect(picture.x).toBeCloseTo(bounds.x, 0);
    expect(picture.width).toBeCloseTo(bounds.width, 0);
    // The phone masks the lower part of the full profile below its inset.
    expect(picture.y - bounds.y).toBeCloseTo(4, 0);
    expect(picture.y + picture.height).toBeGreaterThanOrEqual(
      bounds.y + bounds.height
    );
    expect(bounds.width).toBeGreaterThanOrEqual(350);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    expect(bounds.x + bounds.width / 2).toBeCloseTo(viewport.width / 2, 0);
    await testInfo.attach('homepage', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });
}
