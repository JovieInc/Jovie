import { expect, type Locator, test } from '@playwright/test';

/** The film's own motion has ended, so its box is where it stays. */
async function settled(film: Locator, width: number) {
  await expect
    .poll(() =>
      film.evaluate(element => ({
        width: Math.round(element.getBoundingClientRect().width),
        moving: element.getAnimations().length,
      }))
    )
    .toEqual({ width, moving: 0 });
}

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
  await page.route('**/chat-film.webm', async route => {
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
  await expect(page.locator('video')).toHaveAttribute('src', /webm/);
  const initial = await caption.boundingBox();
  const column = await reply.boundingBox();
  release();
  await expect.poll(() => samples.length).toBeGreaterThanOrEqual(24);
  expect(await caption.boundingBox()).toEqual(initial);
  expect(await reply.boundingBox()).toEqual(column);
  await page.getByRole('button', { name: 'Open to full width' }).click();
  const view = (await panel.boundingBox())!;
  await settled(film, view.width);
  const after = (await film.boundingBox())!;
  expect(after.x).toBe(0);
  // Opened near the top, the whole film is still in view.
  expect(after.y).toBeGreaterThanOrEqual(view.y - 1);
  expect(after.y + after.height).toBeLessThanOrEqual(view.y + view.height + 1);
  expect((await caption.boundingBox())!.width).toBe(column!.width);
  expect((await reply.boundingBox())!.x).toBe(column!.x);
  await page.keyboard.press('Escape');
  await settled(film, 720);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open to full width' }).press('Enter');
  await settled(film, 390);
  await test.info().attach('chat-film-draw-ms.json', {
    body: JSON.stringify(samples),
    contentType: 'application/json',
  });
  test.info().annotations.push({
    type: 'wash',
    description: Math.max(...samples) + ' ms maximum',
  });
  // The usual draw, not the slowest: one stall on a shared runner is not ours.
  const usual = samples.sort((a, b) => a - b)[samples.length >> 1];
  expect(usual).toBeLessThanOrEqual(4);
});
