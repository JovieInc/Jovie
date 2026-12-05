import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { InsightsOverview } from './InsightsOverview';

const meta = {
  title: 'Dashboard/Insights/InsightsOverview',
  component: InsightsOverview,
  args: {
    insights: [],
    analytics: {
      profile_views: 480,
      unique_users: 320,
      subscribers: 24,
      capture_rate: 7.5,
      top_cities: [
        { city: 'Berlin', count: 40 },
        { city: 'Austin', count: 22 },
      ],
      top_countries: [],
      top_referrers: [
        { referrer: 'instagram.com', count: 30 },
        { referrer: 'direct', count: 12 },
      ],
    },
  },
} satisfies Meta<typeof InsightsOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithData: Story = {};

export const NoData: Story = { args: { analytics: null } };
