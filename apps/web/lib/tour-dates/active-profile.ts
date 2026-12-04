import 'server-only';

import { cache } from 'react';
import { getDashboardDataEssential } from '@/app/app/(shell)/dashboard/actions';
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

  if (data.needsOnboarding || data.selectedProfile?.id !== profileId) {
    throw new Error('Unauthorized');
  }

  return getTourDatesForProfile(profileId);
});
