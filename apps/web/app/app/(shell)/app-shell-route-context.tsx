import 'server-only';

import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import { buildAppShellSignInUrl } from '@/lib/auth/build-app-shell-signin-url';
import { getCachedAuth } from '@/lib/auth/cached';
import { captureError } from '@/lib/error-tracking';
import type { AppFlagName } from '@/lib/flags/contracts';
import { getAppFlagValue } from '@/lib/flags/server';
import { withTimeout } from '@/lib/resilience/primitives';
import { getDashboardShellData } from './dashboard/actions';
import type { ServerDashboardData } from './dashboard/actions/dashboard-data';

export interface AppShellRouteContext {
  readonly ok: true;
  readonly userId: string;
  readonly dashboardData: ServerDashboardData;
  /** Managed identity that scopes Presence, Links, Audience, and other contextual views. */
  readonly activeIdentityId: string | null;
  /** Persistence-layer alias retained while creator-profile call sites migrate. */
  readonly profileId: string | null;
}

export interface AppShellRouteError {
  readonly ok: false;
  readonly error: ReactNode;
}

export interface LoadAppShellRouteContextOptions {
  readonly route: string;
  readonly dashboardErrorMessage: string;
  readonly dashboardErrorLogMessage?: string;
  readonly authFailure?: 'redirect' | 'notFound';
  readonly requiredFlag?: AppFlagName;
  readonly authenticatedUserId?: string | null;
}

export interface LoadAuthenticatedAppShellUserOptions {
  readonly route: string;
  readonly authFailure?: 'redirect' | 'notFound';
}

export type AppShellRouteContextResult =
  | AppShellRouteContext
  | AppShellRouteError;

export function requireAppShellDashboardUserId(
  context: AppShellRouteContext,
  route: string
): string {
  const dashboardUserId = context.dashboardData.user?.id;
  if (!dashboardUserId) {
    redirect(buildAppShellSignInUrl(route));
  }

  return dashboardUserId;
}

export async function loadAuthenticatedAppShellUserId({
  route,
  authFailure = 'redirect',
}: LoadAuthenticatedAppShellUserOptions): Promise<string> {
  const { userId } = await getCachedAuth();

  if (!userId) {
    if (authFailure === 'notFound') {
      notFound();
    }

    redirect(buildAppShellSignInUrl(route));
  }

  return userId;
}

export async function loadAppShellRouteContext({
  route,
  dashboardErrorMessage,
  dashboardErrorLogMessage = 'Dashboard data load failed on app shell route',
  authFailure = 'redirect',
  requiredFlag,
  authenticatedUserId = null,
}: LoadAppShellRouteContextOptions): Promise<AppShellRouteContextResult> {
  const userId =
    authenticatedUserId?.trim() ||
    (await loadAuthenticatedAppShellUserId({ route, authFailure }));

  if (requiredFlag) {
    const enabled = await getAppFlagValue(requiredFlag, { userId });
    if (!enabled) {
      notFound();
    }
  }

  // Bounded wait (JOV-8791 / resilience.spec.ts): a wedged shell-data read
  // otherwise pins the whole document on the loading skeleton with no error
  // path (matrix run 41165879189). Past the bound, degrade to the same error
  // result this loader already returns for a failed read.
  let dashboardData: ServerDashboardData;
  try {
    dashboardData = await withTimeout(getDashboardShellData(userId), {
      timeoutMs: 10_000,
      context: `App shell data (${route})`,
    });
  } catch (error) {
    await captureError(dashboardErrorLogMessage, error, { route });
    return {
      ok: false,
      error: <PageErrorState message={dashboardErrorMessage} />,
    };
  }
  if (dashboardData.dashboardLoadError) {
    await captureError(
      dashboardErrorLogMessage,
      dashboardData.dashboardLoadError,
      { route }
    );
    return {
      ok: false,
      error: <PageErrorState message={dashboardErrorMessage} />,
    };
  }

  if (dashboardData.needsOnboarding) {
    redirect(APP_ROUTES.START);
  }

  return {
    ok: true,
    userId,
    dashboardData,
    activeIdentityId: dashboardData.selectedProfile?.id ?? null,
    profileId: dashboardData.selectedProfile?.id ?? null,
  };
}
