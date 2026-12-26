import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { SIDEBAR_MODES } from '@/tests/helpers/sidebar-modes';
import { setTestAuthBypassSession } from '../helpers/auth';
import {
  gotoShellRoute,
  installElectronRuntime,
} from './utils/electron-titlebar-runtime';

import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();
test.use({ storageState: { cookies: [], origins: [] } });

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

test('Mac page titles share one left edge across content widths', async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.E2E_USE_TEST_AUTH_BYPASS !== '1',
    'Requires synthetic creator session'
  );
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 920 });
  await installElectronRuntime(page);
  const starts: number[] = [];
  for (const route of [
    APP_ROUTES.DASHBOARD,
    APP_ROUTES.TASKS,
    APP_ROUTES.PRESENCE,
    APP_ROUTES.SETTINGS_ACCOUNT,
  ]) {
    await gotoShellRoute(page, route);
    const title = page.locator('[data-top-spacing-owner="shell-header"] h1');
    await expect(title).toBeVisible();
    starts.push(await title.evaluate(el => el.getBoundingClientRect().left));
    await testInfo.attach(route.slice(1).replaceAll('/', '-'), {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  }
  expect(Math.max(...starts) - Math.min(...starts)).toBeLessThanOrEqual(1);
  const switcher = page
    .getByRole('heading', { name: 'Account' })
    .getByRole('button');
  await expect(switcher).toHaveCount(0);
  await page.getByTestId('electron-sidebar-toggle').click();
  await expect(page.getByTestId('electron-nav-back')).toBeVisible();
  await expect(switcher).toBeVisible();
  await switcher.press('Enter');
  await expect(page.getByRole('menu', { name: 'Settings' })).toBeVisible();
  await testInfo.attach('settings-sections', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
});
