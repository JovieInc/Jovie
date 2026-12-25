import type { ComponentProps } from 'react';
import type { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';

type DashboardData = ComponentProps<typeof DashboardDataProvider>['value'];

/** Signed-in creator data shared by the UnifiedSidebar stories. */
export const unifiedSidebarStoryData: DashboardData = {
  user: { id: 'story-user' },
  creatorProfiles: [
    {
      id: 'story-profile',
      avatarUrl: null,
      displayName: 'Tim White',
      username: 'timwhite',
      usernameNormalized: 'timwhite',
    } as DashboardData['creatorProfiles'][number],
  ],
  selectedProfile: {
    id: 'story-profile',
    avatarUrl: null,
    displayName: 'Tim White',
    username: 'timwhite',
    usernameNormalized: 'timwhite',
  } as DashboardData['selectedProfile'],
  needsOnboarding: false,
  sidebarCollapsed: false,
  hasSocialLinks: false,
  hasMusicLinks: false,
  isAdmin: false,
  tippingStats: {
    tipClicks: 0,
    qrTipClicks: 0,
    linkTipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
  profileCompletion: {
    percentage: 0,
    completedCount: 0,
    totalCount: 0,
    steps: [],
    profileIsLive: false,
  },
  inboxNavigation: { state: 'empty', pendingCount: 0 },
};
