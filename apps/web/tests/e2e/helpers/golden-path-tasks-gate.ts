import { expect, type Page, type Response } from '@playwright/test';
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

export async function expectFreeTasksGate(page: Page, origin: string) {
  let response: Response | null = null;
  try {
    response = await page.goto(`${origin}${APP_ROUTES.TASKS}`);
    await expect(page.getByTestId('tasks-upgrade-interstitial')).toBeVisible();
  } catch (error) {
    const [workspace, loading, loadError] = await Promise.all([
      page
        .getByTestId('tasks-workspace')
        .isVisible()
        .catch(() => false),
      page
        .getByLabel('Loading Tasks', { exact: true })
        .isVisible()
        .catch(() => false),
      page
        .getByText(
          /^Failed to load (?:tasks data|your workspace)\. Please refresh the page\.$/
        )
        .isVisible()
        .catch(() => false),
    ]);
    throw new Error(
      `Free Tasks upgrade screen unavailable (status=${response?.status() ?? 'none'}, landed=${response ? routeKind(response.url(), origin) : 'none'}, current=${routeKind(page.url(), origin)}, workspace=${workspace}, loading=${loading}, load error=${loadError})`,
      { cause: error }
    );
  }
  await expect(
    page.getByRole('button', { name: 'New Task', exact: true })
  ).toHaveCount(0);
}
