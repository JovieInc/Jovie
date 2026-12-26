import { expect, test } from '@playwright/test';
import { SIDEBAR_MODES } from '@/tests/helpers/sidebar-modes';
import { setTestAuthBypassSession } from '../helpers/auth';

test.use({
  storageState: { cookies: [], origins: [] },
  reducedMotion: 'reduce',
});
test.skip(
  process.env.E2E_USE_TEST_AUTH_BYPASS !== '1',
  'Requires the synthetic creator fixture'
);

const destinations = [
  'app',
  'app/presence',
  'app/contacts',
  'app/settings/account',
  'app/tasks',
  'app/library',
  'app/calendar',
  'app/chat',
] as const satisfies readonly (keyof typeof SIDEBAR_MODES)[];

for (const route of destinations) {
  test(`${route} renders its declared desktop sidebar without a second index`, async ({
    page,
  }, testInfo) => {
    await setTestAuthBypassSession(page, 'creator-ready');
    await page.setViewportSize({ width: 1440, height: 920 });
    const href = route === 'app/contacts' ? route + '?tab=audience' : route;
    await page.goto(
      `/api/dev/test-auth/enter?persona=creator-ready&redirect=${encodeURIComponent(`/${href}`)}`,
      { waitUntil: 'domcontentloaded' }
    );
    await expect(page).toHaveURL(url => url.pathname === `/${route}`);
    const rail = page.locator('#shell-left-rail');
    const index = rail.locator('[data-sidebar-contextual-index]');
    const canvas = page.locator('[data-app-shell-main-plane]');
    for (const width of [1440, 1470]) {
      await page.setViewportSize({ width, height: 920 });
      await expect(rail).toHaveAttribute('data-rail-phase', 'open');
      if (SIDEBAR_MODES[route] === 'contextual') {
        await expect(index).toBeVisible();
        await expect(
          canvas.locator(
            '[data-sidebar-contextual-index], [data-testid="library-stage-tabs"], [data-testid="calendar-filter-rail"], [data-testid="task-sectioned-list"], nav[aria-label$=" views"]'
          )
        ).toHaveCount(0);
        const labels = await index
          .locator(
            '[data-sidebar-contextual-list] nav button[aria-pressed] .truncate'
          )
          .allTextContents();
        for (const name of labels) {
          await expect(
            canvas.getByRole('tab', { name, exact: true })
          ).toHaveCount(0);
          await expect(
            canvas.getByRole('button', { name, exact: true, pressed: true })
          ).toHaveCount(0);
        }
      } else {
        await expect(
          rail
            .getByText(route.startsWith('app/settings') ? 'Account' : 'Home', {
              exact: true,
            })
            .first()
        ).toBeVisible();
        await expect(index).toHaveCount(0);
      }
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await testInfo.attach(`sidebar-${width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    }
  });
}
