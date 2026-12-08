import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import type { ListMember } from '@/lib/ovie/lists/model';
import type { ListCreator } from '@/lib/ovie/lists/types';
import { OvieListMembersTable } from './OvieListMembersTable';
import type { OvieListMemberRow } from './ovie-list-member-rows';

const creators: ListCreator[] = [
  {
    id: 'a',
    username: 'ava',
    displayName: 'Ava',
    avatarUrl: null,
    isVerified: true,
    genres: ['indie pop'],
    spotifyFollowers: 12_000,
    location: 'Los Angeles, CA',
  },
  {
    id: 'b',
    username: 'bed',
    displayName: 'Bedford',
    avatarUrl: null,
    genres: ['folk'],
    spotifyFollowers: 4_000,
    location: 'Nashville, TN',
  },
];

const member = (creatorId: string): ListMember => ({
  creatorId,
  state: 'member',
  rating: creatorId === 'a' ? 4 : null,
  favorite: creatorId === 'a',
  source: 'manual',
  addedAt: '2026-10-04T03:00:00.000Z',
});

const rows: OvieListMemberRow[] = creators.map(c => ({
  rowKey: c.id,
  listId: 'press',
  member: member(c.id),
  creator: c,
}));

const meta: Meta<typeof OvieListMembersTable> = {
  title: 'Admin/Ovie/ListMembersTable',
  component: OvieListMembersTable,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <RightPanelProvider>
        <div className='min-h-120 bg-(--app-shell-content-surface) p-4 text-primary-token'>
          <Story />
        </div>
      </RightPanelProvider>
    ),
  ],
  args: {
    rows,
    busy: false,
    onRunActions: fn(),
    emptyState: <p className='p-4 text-sm text-secondary-token'>No members</p>,
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Loading: Story = {
  args: { isLoading: true, rows: [] },
};

export const SmartView: Story = {
  args: {
    showListNameColumn: true,
    rows: rows.map(row => ({ ...row, listName: 'Press picks' })),
  },
};
