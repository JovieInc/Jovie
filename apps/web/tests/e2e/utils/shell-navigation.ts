import { expect, type Page, test } from '@playwright/test';

export const shellContext = {
  colorScheme: 'dark',
  reducedMotion: 'reduce',
} as const;

export function configureShellNavigation(
  motion: 'reduce' | 'no-preference' = 'reduce'
) {
  test.describe.configure({ retries: 0 });
  test.use({
    colorScheme: shellContext.colorScheme,
    contextOptions: { reducedMotion: motion },
  });
}

export async function waitForShellStory(page: Page) {
  await page
    .locator('body.sb-show-main #storybook-root > *')
    .first()
    .waitFor({ state: 'attached' });
  await waitForShellLayout(page);
}

export async function waitForShellLayout(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect
    .poll(() =>
      page.evaluate(() => {
        const surfaces = document.querySelectorAll(
          '[data-app-shell-body], [data-app-shell-main-plane], #main-content, [data-rail-phase], [data-shell-rail-motion], [data-sidebar-dock], [data-testid="shell-audio-dock"]'
        );
        return Array.from(surfaces).every(
          element =>
            !element.matches(
              '[data-rail-phase="opening"], [data-rail-phase="closing"]'
            ) &&
            !element
              .getAnimations()
              .some(
                animation =>
                  animation.playState === 'running' &&
                  animation.effect?.getComputedTiming().iterations !== Infinity
              )
        );
      })
    )
    .toBe(true);
}
