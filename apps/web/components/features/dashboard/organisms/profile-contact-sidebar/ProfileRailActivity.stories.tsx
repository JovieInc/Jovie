import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileRailActivityView } from './ProfileRailActivity';

const meta = {
  title: 'Features/Dashboard/ProfileContactSidebar/ProfileRailActivity',
  component: ProfileRailActivityView,
  args: {
    loading: false,
    data: {
      profile_views: 52,
      total_clicks: 63,
      top_cities: [],
      top_countries: [],
      top_referrers: [],
    },
  },
  decorators: [
    Story => (
      <div className='w-80 bg-surface-1 p-4'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileRailActivityView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {};

export const Loading: Story = {
  args: { loading: true, data: undefined },
};

/** No visits in the window: one quiet line, same block height. */
export const EmptyNoVisits: Story = {
  args: {
    data: {
      profile_views: 0,
      total_clicks: 0,
      top_cities: [],
      top_countries: [],
      top_referrers: [],
    },
  },
};

export const ErrorUnavailable: Story = {
  args: { data: null, isError: true },
};

/** Views counted, no clicks yet: the zero still shows beside the views. */
export const PartialViewsOnly: Story = {
  args: {
    data: {
      profile_views: 18,
      total_clicks: 0,
      top_cities: [],
      top_countries: [],
      top_referrers: [],
    },
  },
};

/** Offline with no cached numbers: the query is paused, so it stays loading. */
export const OfflineNoCache: Story = {
  args: { loading: true, data: undefined, isFetching: false },
};

export const RtlLoaded: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};

/** Large counts keep tabular numerals on the shared two-column grid. */
export const LongContentLargeCounts: Story = {
  args: {
    data: {
      profile_views: 1_284_903,
      total_clicks: 402_118,
      top_cities: [],
      top_countries: [],
      top_referrers: [],
    },
  },
};
