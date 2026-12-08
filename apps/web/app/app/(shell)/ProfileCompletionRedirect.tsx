'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { isAccountLevelSettingsRoute } from '@/app/app/(shell)/account-level-settings-routes';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { APP_ROUTES } from '@/constants/routes';
import { isAppShellSetupModePath } from '@/lib/app-shell/setup-mode-registry';
import { isProfileComplete } from '@/lib/auth/profile-completeness';

/**
 * Client-side safety net for onboarding redirects.
 *
 * If server-side onboarding checks fail due to network/cache timing,
 * this guard ensures authenticated users without a usable profile
 * are sent to onboarding.
 *
 * Uses the canonical isProfileComplete() check only. Avatar is NOT
 * checked here — it's a soft requirement handled by the onboarding
 * step-resume logic (resolveInitialStep). Adding avatar here causes
 * an infinite redirect loop: /app → /onboarding (ACTIVE guard) → /app.
 *
 * Account-level settings (billing, account, data and deletion) stay
 * reachable, as the server already allows, so a paid account without a
 * profile can still see and manage its plan (JOV-16647).
 */
export function ProfileCompletionRedirect() {
  const { selectedProfile, dashboardLoadError, isAdmin } = useDashboardData();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (
      isAdmin ||
      isAccountLevelSettingsRoute(pathname) ||
      isAppShellSetupModePath(pathname)
    ) {
      return;
    }

    // Don't redirect when profile is null due to a data loading error —
    // the null selectedProfile reflects a transient failure, not a missing
    // profile. Redirecting here would loop: /app → /onboarding → /app.
    if (dashboardLoadError) {
      return;
    }

    if (!selectedProfile) {
      router.replace(APP_ROUTES.START);
      return;
    }

    // Canonical completeness check (username, displayName, isPublic, onboarding).
    if (!isProfileComplete(selectedProfile)) {
      router.replace(APP_ROUTES.START);
    }
  }, [dashboardLoadError, isAdmin, pathname, router, selectedProfile]);

  return null;
}
