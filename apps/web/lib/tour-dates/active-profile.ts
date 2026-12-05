import 'server-only';

import { cache } from 'react';
import { getDashboardDataEssential } from '@/app/app/(shell)/dashboard/actions';
import { E2E_DASHBOARD_PROFILE_ID } from '@/lib/app-shell/e2e-dashboard-profile';
import { getCachedAuth } from '@/lib/auth/cached';
import { getTourDatesForProfile } from '@/lib/tour-dates/queries';

/** Read the active profile for a client query without redirecting its page. */
export const readActiveProfileTourDates = cache(async (profileId: string) => {
  const { userId } = await getCachedAuth();
  if (!userId) {
    throw new Error('Unauthorized');
  }

  const data = await getDashboardDataEssential();
  if (data.dashboardLoadError) {
    throw new Error('Tour dates are temporarily unavailable');
  }

  if (
    profileId === E2E_DASHBOARD_PROFILE_ID ||
    data.needsOnboarding ||
    data.selectedProfile?.id !== profileId
  ) {
    return [];
  }

  return getTourDatesForProfile(profileId);
});
