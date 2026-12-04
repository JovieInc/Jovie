import {
  expect,
  type Page,
  type Request,
  type Response,
} from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { getBillingStatus } from './billing-status';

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

async function observeTasksSurface(page: Page) {
  const [workspace, interstitial, loading, loadError, shell] =
    await Promise.all([
      page
        .getByTestId('tasks-workspace')
        .isVisible()
        .catch(() => false),
      page
        .getByTestId('tasks-upgrade-interstitial')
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
      page
        .locator('[data-app-shell-frame="true"]')
        .first()
        .isVisible()
        .catch(() => false),
    ]);
  return { workspace, interstitial, loading, loadError, shell };
}

export async function expectFreeTasksGate(page: Page, origin: string) {
  let response: Response | null = null;
  let appScriptFailed = false;
  let clientError = false;
  function recordAppScriptFailure(request: Request) {
    const url = URL.parse(request.url());
    if (
      request.resourceType() === 'script' &&
      url?.origin === origin &&
      url.pathname.startsWith('/_next/static/')
    ) {
      appScriptFailed = true;
    }
  }
  function recordHttpFailure(result: Response) {
    if (result.status() >= 400) recordAppScriptFailure(result.request());
  }
  function recordClientError() {
    clientError = true;
  }
  page.on('requestfailed', recordAppScriptFailure);
  page.on('response', recordHttpFailure);
  page.on('pageerror', recordClientError);
  try {
    response = await page.goto(`${origin}${APP_ROUTES.TASKS}`);
    await expect(page.getByTestId('tasks-upgrade-interstitial')).toBeVisible();
  } catch (error) {
    const surface = await observeTasksSurface(page);
    const responseEnd = response?.request().timing().responseEnd;
    const documentComplete =
      responseEnd === undefined ? 'unknown' : responseEnd >= 0;
    throw new Error(
      `Free Tasks upgrade screen unavailable (status=${response?.status() ?? 'none'}, landed=${response ? routeKind(response.url(), origin) : 'none'}, current=${routeKind(page.url(), origin)}, workspace=${surface.workspace}, interstitial=${surface.interstitial}, loading=${surface.loading}, load error=${surface.loadError}, shell=${surface.shell}, document complete=${documentComplete}, app script failure=${appScriptFailed}, client error=${clientError})`,
      { cause: error }
    );
  } finally {
    page.off('requestfailed', recordAppScriptFailure);
    page.off('response', recordHttpFailure);
    page.off('pageerror', recordClientError);
  }
  await expect(
    page.getByRole('button', { name: 'New Task', exact: true })
  ).toHaveCount(0);
}

/**
 * After Stripe TEST entitlement, Tasks must render the Pro workspace — not the
 * free upgrade interstitial. One reload covers server entitlement lag behind a
 * billing status that already reads Pro.
 */
export async function expectPaidTasksWorkspace(page: Page, origin: string) {
  const openTasks = async () => page.goto(`${origin}${APP_ROUTES.TASKS}`);
  await openTasks();
  const workspace = page.getByTestId('tasks-workspace');
  try {
    await expect(workspace).toBeVisible({ timeout: 30_000 });
  } catch (firstError) {
    const before = await observeTasksSurface(page);
    const billing = await getBillingStatus(page).catch(() => null);
    if (before.interstitial && billing?.isPro === true) {
      await openTasks();
      try {
        await expect(workspace).toBeVisible({ timeout: 30_000 });
      } catch (retryError) {
        const after = await observeTasksSurface(page);
        throw new Error(
          `Paid Tasks workspace unavailable after entitlement reload (current=${routeKind(page.url(), origin)}, workspace=${after.workspace}, interstitial=${after.interstitial}, loading=${after.loading}, load error=${after.loadError}, shell=${after.shell}, billing.isPro=${billing.isPro}, plan=${billing.plan ?? 'none'})`,
          { cause: retryError }
        );
      }
    } else {
      throw new Error(
        `Paid Tasks workspace unavailable (current=${routeKind(page.url(), origin)}, workspace=${before.workspace}, interstitial=${before.interstitial}, loading=${before.loading}, load error=${before.loadError}, shell=${before.shell}, billing.isPro=${billing?.isPro ?? 'unknown'}, plan=${billing?.plan ?? 'none'})`,
        { cause: firstError }
      );
    }
  }
  await expect(page.getByTestId('tasks-upgrade-interstitial')).toHaveCount(0);
}
