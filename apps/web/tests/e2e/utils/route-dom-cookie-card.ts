import type { Page } from '@playwright/test';
import { shouldSuppressCookieBannerForPathname } from '../../../lib/cookies/banner-visibility';
import { isCookieBannerRequiredFromCookieString } from '../../../lib/cookies/consent-regions';

/**
 * Wait until a page looks the way a first-time visitor sees it: the cookie
 * card on screen when the app's own rules call for it, then a layout that has
 * stopped moving. Throws when the card should show and never does, because a
 * page measured without it hides every overlap it causes.
 */
export async function waitForCookieCard(
  page: Page,
  timeout = 15_000
): Promise<void> {
  const { pathname } = new URL(page.url());
  const visitor = await page.evaluate(() => ({
    cookie: document.cookie,
    chose: localStorage.getItem('jv_cc') !== null,
    globalPrivacyControl:
      (navigator as Navigator & { globalPrivacyControl?: boolean })
        .globalPrivacyControl === true,
  }));
  if (
    !visitor.chose &&
    !visitor.globalPrivacyControl &&
    !shouldSuppressCookieBannerForPathname(pathname) &&
    isCookieBannerRequiredFromCookieString(visitor.cookie)
  ) {
    await page
      .getByTestId('cookie-banner')
      .waitFor({ state: 'visible', timeout })
      .catch(() => {
        throw new Error(
          `${pathname} should show the cookie card, but it did not appear within ${timeout / 1000}s`
        );
      });
  }

  const readLayout = () =>
    page.evaluate(() => {
      const card = document.querySelector('[data-testid="cookie-banner"]');
      const rect = card?.getBoundingClientRect();
      return JSON.stringify([
        document.fonts.status,
        document.documentElement.scrollHeight,
        rect?.top,
        rect?.height,
      ]);
    });
  const deadline = Date.now() + timeout;
  let previous = await readLayout();
  let matches = 0;
  while (matches < 3) {
    if (Date.now() > deadline)
      throw new Error(
        `${pathname} did not stop moving within ${timeout / 1000}s`
      );
    await page.waitForTimeout(100);
    const current = await readLayout();
    matches =
      current === previous && current.startsWith('["loaded"') ? matches + 1 : 0;
    previous = current;
  }
}
