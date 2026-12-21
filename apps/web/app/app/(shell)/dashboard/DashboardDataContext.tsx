'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { UNKNOWN_INBOX_NAVIGATION_AVAILABILITY } from '@/lib/inbox/navigation-availability';
import { UNKNOWN_AVATAR_QUALITY } from '@/lib/profile/avatar-quality';
import { applyCacheScope } from '@/lib/queries/cache-isolation';
import type { DashboardData } from './actions';

export interface DashboardDataContextValue extends DashboardData {
  /** Managed objects available to the account. */
  readonly identities: DashboardData['creatorProfiles'];
  /** Identity whose data and actions scope the current dashboard. */
  readonly activeIdentity: DashboardData['selectedProfile'];
  readonly updateSelectedProfileSettings?: (
    profileId: string,
    settings: Record<string, unknown>
  ) => void;
}

export const DashboardDataContext =
  createContext<DashboardDataContextValue | null>(null);

const EMPTY_PROFILE_COMPLETION: DashboardData['profileCompletion'] = {
  percentage: 0,
  completedCount: 0,
  totalCount: 0,
  steps: [],
  profileIsLive: false,
};

function normalizeDashboardData(value: DashboardData): DashboardData {
  return {
    ...value,
    avatarQuality: value.avatarQuality ?? UNKNOWN_AVATAR_QUALITY,
    bioLinkActivation: value.bioLinkActivation ?? null,
    inboxNavigation:
      value.inboxNavigation ?? UNKNOWN_INBOX_NAVIGATION_AVAILABILITY,
    profileCompletion: value.profileCompletion ?? EMPTY_PROFILE_COMPLETION,
  };
}

interface DashboardDataProviderProps {
  readonly value: DashboardData;
  readonly children: React.ReactNode;
}

export function DashboardDataProvider({
  value,
  children,
}: Readonly<DashboardDataProviderProps>) {
  const [selectedProfile, setSelectedProfile] = useState(value.selectedProfile);

  useEffect(() => {
    setSelectedProfile(value.selectedProfile);
  }, [value.selectedProfile]);

  useEffect(() => {
    applyCacheScope({
      profileId: selectedProfile?.id ?? null,
    });
  }, [selectedProfile?.id]);

  const updateSelectedProfileSettings = useCallback(
    (profileId: string, settings: Record<string, unknown>) => {
      setSelectedProfile(current =>
        current?.id === profileId
          ? {
              ...current,
              settings: { ...(current.settings ?? {}), ...settings },
            }
          : current
      );
    },
    []
  );

  const normalizedValue = useMemo(
    () => ({
      ...normalizeDashboardData(value),
      identities: value.creatorProfiles,
      activeIdentity: selectedProfile,
      selectedProfile,
      updateSelectedProfileSettings,
    }),
    [selectedProfile, updateSelectedProfileSettings, value]
  );

  return (
    <DashboardDataContext.Provider value={normalizedValue}>
      {children}
    </DashboardDataContext.Provider>
  );
}

/**
 * For chrome that also renders in the shell skeleton (desktop titlebar), which
 * mounts before DashboardShellPrivacyBoundary provides dashboard data.
 */
export function useOptionalDashboardData(): DashboardDataContextValue | null {
  return useContext(DashboardDataContext);
}

export function useDashboardData(): DashboardDataContextValue {
  const context = useContext(DashboardDataContext);
  if (!context) {
    throw new TypeError(
      'useDashboardData must be used within a DashboardDataProvider'
    );
  }
  return context;
}
