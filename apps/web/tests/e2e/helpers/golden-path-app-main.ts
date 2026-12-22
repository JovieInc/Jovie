import { expect, type Page } from '@playwright/test';

/**
 * The loaded app page. A loading shell paints its own `<main>` without this id
 * while the loaded page streams in hidden, so a bare `main` can match several.
 */
export async function expectAppMain(page: Page) {
  await expect(
    page.locator('#main-content').filter({ visible: true })
  ).toBeVisible();
}
