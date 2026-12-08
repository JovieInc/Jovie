'use client';

import { useEffect, useMemo, useState } from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { useSessionSafe } from '@/hooks/useJovieAuth';
import { hasAdvancedFeatures } from '@/lib/entitlements/registry';
import { UNKNOWN_AVATAR_QUALITY } from '@/lib/profile/avatar-quality';
import { useBillingStatusQuery } from '@/lib/queries';
import { type Artist, convertDrizzleCreatorProfileToArtist } from '@/types/db';

export function useSettingsContext() {
  const dashboardData = useDashboardData();
  const selectedArtist = useMemo(
    () =>
      dashboardData.selectedProfile
        ? convertDrizzleCreatorProfileToArtist(dashboardData.selectedProfile)
        : null,
    [dashboardData.selectedProfile]
  );
  const [artist, setArtist] = useState<Artist | null>(selectedArtist);

  useEffect(() => {
    setArtist(selectedArtist);
  }, [selectedArtist]);
  const { isLoaded: isSessionLoaded, isSignedIn } = useSessionSafe();
  const { data: billingData } = useBillingStatusQuery({
    enabled: isSessionLoaded && isSignedIn,
  });
  const isPro = billingData?.isPro ?? false;
  const isGrowth = hasAdvancedFeatures(billingData?.plan);

  return {
    artist,
    setArtist,
    avatarQuality: dashboardData.avatarQuality ?? UNKNOWN_AVATAR_QUALITY,
    isPro,
    isGrowth,
    isAdmin: dashboardData.isAdmin,
  };
}
