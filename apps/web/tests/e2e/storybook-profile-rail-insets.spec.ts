import { expect, type Locator, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellLayout,
} from './utils/shell-navigation';

configureShellNavigation();

async function boundsOf(item: Locator) {
  await expect(item).toBeVisible();
  return item.evaluate(element => {
    const { left, right } = element.getBoundingClientRect();
    return { left, right };
  });
}

for (const [width, inset] of [
  [1440, 16],
  [390, 12],
] as const) {
  for (const state of ['loaded', 'loading', 'error', 'edit'] as const) {
    test(`profile rail keeps its inset at ${width}px in ${state}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      // The loading story becomes the real timeout error after ten seconds.
      const story = state === 'error' ? 'loading' : state;
      await page.goto(
        `/iframe.html?id=dashboard-profilecontactsidebar--${story}&viewMode=story`,
        { waitUntil: 'domcontentloaded' }
      );
      const rail = page.locator('[data-right-rail-workspace]');
      const text = (value: string) => rail.getByText(value, { exact: true });
      const items: Locator[] = [];
      if (state === 'error') {
        items.push(
          text('Your profile couldn’t load'),
          text('Check your connection and try again.')
        );
      } else if (state === 'loading') {
        items.push(
          rail.getByTestId('profile-preview-skeleton-avatar'),
          rail.getByTestId('profile-preview-skeleton-share-row')
        );
      } else {
        items.push(
          rail.getByTestId('entity-header-title'),
          rail.getByRole('img', { name: 'Sasha Waves' }).first()
        );
        if (state === 'edit') {
          items.push(
            rail.getByTestId('drawer-tabs'),
            text('Los Angeles, CA').last()
          );
        } else {
          items.push(
            text('Location'),
            text('Los Angeles, CA'),
            rail.getByTestId('profile-preview-share-row')
          );
        }
      }
      if (state === 'loading' || state === 'loaded') {
        items.push(text('Activity'), text('Last 30 Days'));
      }

      await expect(items[0]).toBeVisible({ timeout: 60_000 });
      await waitForShellLayout(page);
      await testInfo.attach(`${state}-${width}.png`, {
        body: await rail.screenshot(),
        contentType: 'image/png',
      });
      const bounds = await boundsOf(rail);
      for (const item of items) {
        const box = await boundsOf(item);
        expect
          .soft(box.left - bounds.left, `left of ${item}`)
          .toBeGreaterThanOrEqual(inset);
        expect
          .soft(bounds.right - box.right, `right of ${item}`)
          .toBeGreaterThanOrEqual(inset);
      }
    });
  }
}
