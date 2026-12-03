import { expect, test } from '@playwright/test';
import { openHomeWelcome } from './helpers/golden-path-home-welcome';

// Navigation/fixture timing only; real Home/auth coverage stays in golden-path.
test('reads the interactive composer while an image is still loading', async ({
  page,
}) => {
  test.setTimeout(10_000);
  let releaseImage = () => {};
  const imageReady = new Promise<void>(resolve => {
    releaseImage = resolve;
  });
  await page.route('**/slow-welcome-image', async route => {
    await imageReady;
    await route.abort();
  });
  await page.route('**/app/chat', route =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html><body>
        <h2 data-testid="chat-empty-state-greeting-text">Welcome</h2>
        <div data-testid="chat-composer-surface">
          <input aria-label="Chat message input" style="width: 40px">
        </div>
        <img src="/slow-welcome-image" alt="">
        <script>
          globalThis.setTimeout(() => {
            const composer = document.querySelector('[data-testid="chat-composer-surface"]');
            composer.querySelector('input').style.width = '200px';
            composer.setAttribute('data-interactive-ready', 'true');
          }, 1000);
        </script>
      </body></html>`,
    })
  );
  try {
    const welcome = await openHomeWelcome(page);
    expect(welcome.initialGreeting).toBe('Welcome');
    expect(welcome.before?.width).toBeGreaterThan(150);
    expect(welcome.before?.height).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.readyState)).toBe('interactive');
  } finally {
    releaseImage();
  }
});
