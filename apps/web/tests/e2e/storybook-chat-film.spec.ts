import { expect, test } from '@playwright/test';

test('a virtualized film loads without shift and widens around the press within the wash budget', async ({
  page,
}) => {
  const samples: number[] = [];
  await page.exposeFunction('recordFilmDraw', (ms: number) => samples.push(ms));
  await page.addInitScript(() => {
    let started = 0;
    window.VideoFrame = new Proxy(VideoFrame, {
      construct(target, args) {
        started = performance.now();
        return Reflect.construct(target, args);
      },
    });
    const original = CanvasRenderingContext2D.prototype.putImageData;
    CanvasRenderingContext2D.prototype.putImageData = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof original>
    ) {
      Reflect.apply(original, this, args);
      if (this.canvas.classList.contains('chat-film-light')) {
        void (
          window as Window &
            typeof globalThis & {
              recordFilmDraw: (ms: number) => Promise<void>;
            }
        ).recordFilmDraw(performance.now() - started);
      }
    } as typeof original;
  });
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/jovie-link-demo-16x9.mp4', async route => {
    await pending;
    await route.continue();
  });
  await page.goto('/iframe.html?id=jovie-chatfilm--default&viewMode=story', {
    waitUntil: 'domcontentloaded',
  });
  const film = page.locator('.chat-film-frame');
  const caption = page.locator('figcaption');
  const panel = page.getByTestId('chat-message-scroll');
  const reply = page.getByText('Here’s the final cut.');
  await expect(film).toHaveCSS('width', '720px', { timeout: 90000 });
  await expect(page.locator('video')).toHaveAttribute('src', /mp4/);
  const initial = await caption.boundingBox();
  const column = await reply.boundingBox();
  release();
  await expect.poll(() => samples.length).toBeGreaterThanOrEqual(24);
  expect(await caption.boundingBox()).toEqual(initial);
  expect(await reply.boundingBox()).toEqual(column);
  const before = await film.boundingBox();
  await page.getByRole('button', { name: 'Open to full width' }).click();
  await expect
    .poll(async () => Math.round((await film.boundingBox())!.width))
    .toBe((await panel.boundingBox())!.width);
  const after = await film.boundingBox();
  expect(after!.x).toBe(0);
  expect(
    Math.abs(after!.y + after!.height / 2 - before!.y - before!.height / 2)
  ).toBeLessThan(2);
  expect((await caption.boundingBox())!.width).toBe(column!.width);
  expect((await reply.boundingBox())!.x).toBe(column!.x);
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => Math.round((await film.boundingBox())!.width))
    .toBe(720);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open to full width' }).press('Enter');
  await expect
    .poll(async () => Math.round((await film.boundingBox())!.width))
    .toBe(390);
  await test.info().attach('Draw times in milliseconds', {
    body: JSON.stringify(samples),
    contentType: 'application/json',
  });
  test.info().annotations.push({
    type: 'wash',
    description: Math.max(...samples) + ' ms maximum',
  });
  expect(Math.max(...samples)).toBeLessThanOrEqual(4);
});
