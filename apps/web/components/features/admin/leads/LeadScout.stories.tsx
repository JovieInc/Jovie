import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { artists, stubScout } from './fixtures/scout';
import LeadScout from './LeadScout';

const meta = {
  title: 'Admin/Leads/Scout',
  component: LeadScout,
  beforeEach: stubScout,
  decorators: [
    function WithReviews(Story) {
      const [client] = useState(() => new QueryClient());
      return (
        <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>
      );
    },
  ],
  args: {
    leads: artists,
    more: false,
    loadingMore: false,
    loadMore: () => {},
    search: '',
  },
} satisfies Meta<typeof LeadScout>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Namesakes: Story = {};
export const NoMatches: Story = { args: { search: 'unlisted' } };
