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
import { useWaitingAvailability } from '@/lib/inbox/useWaitingAvailability';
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
    profileCompletion: value.profileCompletion ?? EMPTY_PROFILE_COMPLETION,
  };
}

interface DashboardDataProviderProps {
  readonly value: DashboardData;
  /**
   * Set by the streamed loading shell, whose data is a stand-in. Its empty
   * profile means "not known yet", so it must never move the cache fence.
   */
  readonly isPlaceholder?: boolean;
  readonly children: React.ReactNode;
}

export function DashboardDataProvider({
  value,
  isPlaceholder = false,
  children,
}: Readonly<DashboardDataProviderProps>) {
  const [selectedProfile, setSelectedProfile] = useState(value.selectedProfile);

  useEffect(() => {
    setSelectedProfile(value.selectedProfile);
  }, [value.selectedProfile]);

  useEffect(() => {
    if (isPlaceholder) return;
    applyCacheScope({
      profileId: selectedProfile?.id ?? null,
    });
  }, [isPlaceholder, selectedProfile?.id]);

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

  const inboxNavigation = useWaitingAvailability(
    selectedProfile?.id,
    value.inboxNavigation
  );
  const normalizedValue = useMemo(
    () => ({
      ...normalizeDashboardData(value),
      inboxNavigation: inboxNavigation ?? UNKNOWN_INBOX_NAVIGATION_AVAILABILITY,
      identities: value.creatorProfiles,
      activeIdentity: selectedProfile,
      selectedProfile,
      updateSelectedProfileSettings,
    }),
    [inboxNavigation, selectedProfile, updateSelectedProfileSettings, value]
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
