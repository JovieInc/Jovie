import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { ANALYTICS_PAGE_RANGES } from '@/components/features/dashboard/dashboard-analytics/types';
import { STABLE_CACHE } from '@/lib/queries/cache-strategies';
import { queryKeys } from '@/lib/queries/keys';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import { AudienceInsightsView } from './AudienceInsightsView';

const profile = {
  id: 'profile-1',
  userId: 'story-user',
  username: 'midnightsignal',
  displayName: 'Midnight Signal',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
} as DashboardData['creatorProfiles'][0];

const dashboardData = {
  user: { id: 'story-user' },
  creatorProfiles: [profile],
  selectedProfile: profile,
  needsOnboarding: false,
  sidebarCollapsed: false,
  hasSocialLinks: true,
  hasMusicLinks: true,
  isAdmin: false,
} as DashboardData;

const analytics: DashboardAnalyticsResponse = {
  profile_views: 120,
  unique_users: 48,
  subscribers: 6,
  top_cities: [{ city: 'Berlin', count: 11 }],
  top_countries: [{ country: 'DE', count: 11 }],
  top_referrers: [{ referrer: 'instagram.com', count: 9 }],
  top_links: [{ id: 'listen', url: 'listen', clicks: 5 }],
  top_operating_systems: [{ os: 'iOS', count: 14 }],
};

function StoryFrame({ children }: { readonly children: ReactNode }) {
  const [client] = useState(() => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { ...STABLE_CACHE, retry: false } },
    });
    for (const range of ANALYTICS_PAGE_RANGES) {
      queryClient.setQueryData(queryKeys.dashboard.analytics(range), analytics);
    }
    return queryClient;
  });
  return (
    <DashboardDataProvider value={dashboardData}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </DashboardDataProvider>
  );
}

const meta = {
  title: 'Features/Dashboard/Audience/AudienceInsightsView',
  component: AudienceInsightsView,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story: () => ReactNode) => (
      <StoryFrame>
        <Story />
      </StoryFrame>
    ),
  ],
} satisfies Meta<typeof AudienceInsightsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
