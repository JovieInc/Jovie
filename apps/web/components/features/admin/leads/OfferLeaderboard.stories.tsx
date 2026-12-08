import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OfferLeaderboard } from '@/app/app/(shell)/admin/growth/OfferLeaderboard';

const meta = {
  title: 'Admin/Growth/Offer Leaderboard',
  component: OfferLeaderboard,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof OfferLeaderboard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = {
  args: {
    offers: [
      {
        offerVersion: 'artist-profile-v1',
        visits: 100,
        paid: 12,
        paidRate: 0.12,
      },
      {
        offerVersion: 'release-preview-v2',
        visits: 50,
        paid: 3,
        paidRate: 0.06,
      },
      {
        offerVersion: 'independent-artist-release-window-profile-preview-v1',
        visits: 8,
        paid: 1,
        paidRate: null,
      },
    ],
  },
};

export const Empty: Story = { args: { offers: [] } };

export const Unavailable: Story = { args: { offers: null } };
