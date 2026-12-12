import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import type { ListMember } from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import { OvieListCreatorDetailRail } from './OvieListCreatorDetailRail';

const creator: ListCreator = {
  id: 'a',
  username: 'ava',
  displayName: 'Ava',
  avatarUrl: null,
  isVerified: true,
  genres: ['indie pop', 'dream pop'],
  spotifyFollowers: 45_000,
  location: 'Los Angeles, CA',
};

const member: ListMember = {
  creatorId: 'a',
  state: 'member',
  rating: 4,
  favorite: true,
  source: 'manual',
  addedAt: '2026-10-04T03:00:00.000Z',
};

const meta: Meta<typeof OvieListCreatorDetailRail> = {
  title: 'Admin/Ovie/ListCreatorDetailRail',
  component: OvieListCreatorDetailRail,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='flex min-h-120 justify-end bg-(--app-shell-content-surface) text-primary-token'>
        <Story />
      </div>
    ),
  ],
  args: {
    creator,
    member,
    busy: false,
    onClose: fn(),
    onRate: fn(),
    onFavorite: fn(),
    onRemove: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Selected: Story = {};

export const Suggested: Story = {
  args: {
    member: {
      ...member,
      state: 'suggested',
      suggestionReasons: [
        'Similar genre to recent adds',
        'Strong follower growth',
      ],
    },
  },
};

export const Closed: Story = {
  args: { member: null },
};
