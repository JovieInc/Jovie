/**
 * Signed-in startup (visual stability) guard, JOV-18065.
 *
 * The browser's session result can land before React has started the page. When
 * it only confirms the user the server rendered for, the page must stay up and
 * never step back to "Loading your workspace…".
 *
 * The app is always dark, so a light device must start the same way. Without
 * patches/next-themes@0.4.6.patch, next-themes publishes a new theme value when
 * it reads a light device and brings the loading screen back.
 */
import { expect, test } from '@playwright/test';

const LOADS = 8;
const DELAY_MS = 600;

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 390, height: 844 },
});

for (const { path, persona, colorScheme } of (
  ['dark', 'light'] as const
).flatMap(colorScheme => [
  { path: '/app/tasks', persona: 'creator-ready', colorScheme },
  { path: '/app/ov/screenshots', persona: 'admin', colorScheme },
])) {
  test(`${path} never falls back to the loading screen while it starts on a ${colorScheme} device`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(() => {
      const shown: string[] = [];
      Object.assign(globalThis, { __startup: shown });
      const isVisible = (element: Element | undefined) =>
        Boolean(element?.getClientRects().length);
      const sample = () => {
        const loading = [...document.querySelectorAll('p[role=status]')].find(
          element => element.textContent?.includes('Loading your workspace')
        );
        const shell = [
          ...document.querySelectorAll('[data-app-shell-frame]'),
        ].find(element => !element.closest('[hidden]'));
        const state = isVisible(loading)
          ? 'loading'
          : isVisible(shell)
            ? 'page'
            : 'blank';
        if (shown.at(-1) !== state) shown.push(state);
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });

    await page.goto(
      `/api/dev/test-auth/enter?persona=${persona}&session=better-auth&redirect=${path}`
    );
    await expect(page).toHaveURL(url => url.pathname === path);

    // Hold back some scripts so the session result arrives first.
    let scripts = 0;
    await page.route(/\/_next\/static\/.*\.js/, async route => {
      scripts += 1;
      if (scripts % 7 === 0) {
        await new Promise(resolve => setTimeout(resolve, DELAY_MS));
      }
      await route.continue();
    });

    for (let load = 0; load < LOADS; load += 1) {
      const session = page.waitForResponse(/\/api\/auth\/get-session/);
      await page.goto(path, { waitUntil: 'load' });
      await session;
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[data-app-shell-frame]')].some(
          shell =>
            shell.getClientRects().length > 0 &&
            Object.keys(shell).some(key => key.startsWith('__reactFiber'))
        )
      );

      const shown = await page.evaluate(
        () => (globalThis as unknown as { __startup: string[] }).__startup
      );
      const firstPage = shown.indexOf('page');
      expect(firstPage, `load ${load + 1}: ${shown}`).toBeGreaterThan(-1);
      expect(shown.slice(firstPage), `load ${load + 1}`).not.toContain(
        'loading'
      );
    }
  });
}
