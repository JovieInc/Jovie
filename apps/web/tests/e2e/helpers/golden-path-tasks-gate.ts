import {
  expect,
  type Locator,
  type Page,
  type Response,
} from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

function routeKind(url: string, origin: string): string {
  const target = URL.parse(url);
  if (target?.origin !== origin) return 'off-origin';
  const path = target.pathname;
  if (path === APP_ROUTES.TASKS) return 'tasks';
  if (path === APP_ROUTES.DASHBOARD_TASKS) return 'legacy-tasks';
  if (path === APP_ROUTES.CHAT) return 'chat';
  if (path.startsWith(APP_ROUTES.SIGNIN) || path === APP_ROUTES.AUTH_START) {
    return 'auth';
  }
  if (path === APP_ROUTES.START || path === APP_ROUTES.CLAIM_START) {
    return 'onboarding';
  }
  return 'other';
}

/** Visible copies over all copies, so a duplicate never reads as absent. */
async function copies(locator: Locator): Promise<string> {
  try {
    const visible = await locator.filter({ visible: true }).count();
    return `${visible}/${await locator.count()}`;
  } catch {
    return 'unreadable';
  }
}

export async function expectFreeTasksGate(page: Page, origin: string) {
  const upgrade = page.getByTestId('tasks-upgrade-interstitial');
  let response: Response | null = null;
  try {
    response = await page.goto(`${origin}${APP_ROUTES.TASKS}`);
    // Next can retain a hidden copy of the route while the live shell mounts.
    await expect(upgrade.filter({ visible: true })).toBeVisible();
  } catch (error) {
    const [lock, workspace, loading, loadError] = await Promise.all([
      copies(upgrade),
      copies(page.getByTestId('tasks-workspace')),
      copies(page.getByLabel('Loading Tasks', { exact: true })),
      copies(
        page.getByText(
          /^Failed to load (?:tasks data|your workspace)\. Please refresh the page\.$/
        )
      ),
    ]);
    throw new Error(
      `Free Tasks upgrade screen unavailable (status=${response?.status() ?? 'none'}, landed=${response ? routeKind(response.url(), origin) : 'none'}, current=${routeKind(page.url(), origin)}, visible/total: upgrade=${lock}, workspace=${workspace}, loading=${loading}, load error=${loadError})`,
      { cause: error }
    );
  }
  await expect(
    page.getByRole('button', { name: 'New Task', exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByTestId('tasks-workspace').filter({ visible: true })
  ).toHaveCount(0);
}
