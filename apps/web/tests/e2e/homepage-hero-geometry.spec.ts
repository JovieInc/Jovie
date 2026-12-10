import sharp from 'sharp';
import { expect, test } from './setup';

test.use({
  colorScheme: 'dark',
  reducedMotion: 'reduce',
  storageState: { cookies: [], origins: [] },
});

test('feathers the hero light at both edges on an ultrawide viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 3440, height: 1440 });
  await page.goto('/');
  await expect(page.getByTestId('homepage-primary-cta')).toBeVisible();
  const light = page.locator('.hv3-keylight--cukwe');
  await expect(light).toBeVisible();
  const box = await light.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const image = await page.screenshot({ scale: 'css', animations: 'disabled' });
  for (const x of [box.x, box.x + box.width]) {
    const { data, info } = await sharp(image)
      .extract({ left: Math.floor(x) - 4, top: 48, width: 8, height: 16 })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const jump = Array.from(
      { length: 3 },
      (_, channel) =>
        Array.from({ length: info.height }, (_, row) => {
          const left = (row * info.width + 1) * info.channels + channel;
          return Number(data[left + 5 * info.channels]) - Number(data[left]);
        }).reduce((sum, delta) => sum + Math.abs(delta), 0) / info.height
    );
    expect(Math.max(...jump), `hard light edge at x=${x}`).toBeLessThanOrEqual(
      4
    );
  }
});

test('keeps the mobile product focal region inside the Pen-sized window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('homepage-primary-cta')).toBeVisible();
  const hero = page.getByTestId('marketing-section-hero');
  const stage = hero.locator('.hv3-stage--hero');
  const window = hero.locator('.hv3-window');
  const capture = window.locator('img[data-real-capture="workspace"]');
  await expect(capture).toHaveCSS('object-position', '100% 0%');
  const sourceWidth = await capture.evaluate(
    async (element: HTMLImageElement) => {
      await element.decode();
      return (
        Number(new URL(element.currentSrc).searchParams.get('w')) ||
        element.naturalWidth
      );
    }
  );
  expect(sourceWidth).toBeGreaterThanOrEqual(1280);
  const [stageBox, windowBox, nextBox] = await Promise.all([
    stage.boundingBox(),
    window.boundingBox(),
    page.locator('#feature-split .hv3-rule').boundingBox(),
  ]);
  expect(stageBox).not.toBeNull();
  expect(windowBox).not.toBeNull();
  expect(nextBox).not.toBeNull();
  if (!stageBox || !windowBox || !nextBox) return;
  expect(stageBox.width).toBeCloseTo(342, 0);
  expect(stageBox.height).toBeCloseTo(420, 0);
  expect(windowBox.x).toBeCloseTo(stageBox.x, 0);
  expect(windowBox.width).toBeCloseTo(stageBox.width, 0);
  expect(nextBox.y - (windowBox.y + windowBox.height)).toBeLessThanOrEqual(24);
});
