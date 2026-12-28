import 'server-only';

import { redirect } from 'next/navigation';
import { APP_ROUTES } from '@/constants/routes';
import { getCachedAuth } from '@/lib/auth/cached';
import { assertPageAccount } from '@/lib/auth/page-account.server';
import { getDashboardDataEssential } from './actions/dashboard-data';

export async function requireProfileId(): Promise<string> {
  const [{ userId }, data] = await Promise.all([
    getCachedAuth(),
    getDashboardDataEssential(),
  ]);

  await assertPageAccount({
    accountId: userId,
    artistId: data.selectedProfile?.id ?? null,
    artists: data.creatorProfiles,
  });

  if (data.needsOnboarding && !data.dashboardLoadError) {
    redirect(APP_ROUTES.START);
  }

  if (!data.selectedProfile) {
    redirect(APP_ROUTES.START);
  }

  return data.selectedProfile.id;
}
